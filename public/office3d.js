// The building: walls, glass partitions, windows, wall decor, rugs and the floor with its baked light. Everything that
// never moves is merged per 900-unit cell, and all uneven light on the floor (contact shadows, the foot of the walls,
// pools under the ceiling panels, daylight at the windows, the tint of each room) lives in one computed texture that
// the floor shader reads, instead of transparent layers drawn over the floor.

import * as THREE from 'three';
import { box, sbox, plate, cyl, sph, leaf, turned, paint, merge, bakeAO, shade, mix, MATTE, SATIN, GLOSS } from './geometry3d.js';
import { makeSkyline, makePrints, PRINT, printUV, lit } from './screens3d.js';
import { mergeGeometries } from './vendor/BufferGeometryUtils.js';

const WALL = '#ece4d6';
const TRIM = '#3a4453';
const N_HEIGHT = 280;

// Every room has its own identity: `look` picks its furniture colours, `floor` multiplies the floor, `wall` is its
// accent paint, `light` the colour of its lamps, `rug` its carpet [field, border].
const STYLE = {
  'WEST WORKSPACE': { look: 'west', floor: [0.52, 0.72, 0.76], wall: '#4fa39b' },
  'EAST WORKSPACE': { look: 'east', floor: [0.82, 0.8, 0.68], wall: '#e6b557' },
  'TOWN HALL': { look: 'hall', floor: [0.5, 0.66, 0.92], wall: '#3f6fb4', light: [1.04, 1, 0.94] },
  SERVER: { look: 'meet', floor: [0.52, 0.6, 0.72], wall: '#2b3950', light: [0.84, 1, 1.12], dim: 0.86 },
  'WC NAM': { look: 'meet', floor: [0.82, 1.02, 1], wall: '#7fc4bd' },
  'WC NU': { look: 'meet', floor: [1.06, 0.93, 0.92], wall: '#e9a69a' },
  LOUNGE: { look: 'lounge', floor: [0.96, 0.84, 0.72], wall: '#3f8f6d', light: [1.1, 1, 0.86], rug: ['#3f8f6d', '#f3dcae'] },
  DIRECTOR: { look: 'director', floor: [0.66, 0.5, 0.42], wall: '#7d2f38', light: [1.08, 0.98, 0.86], rug: ['#7d2f38', '#d5a94c'] },
  PANTRY: { look: 'cafe', floor: [1.06, 1.04, 0.98], wall: '#f0b73a', light: [1.08, 1.01, 0.9] },
  'MEETING A': { look: 'meet', rug: ['#46689b', '#d9e2ee'] },
  'MEETING B': { look: 'west', rug: ['#2f8f8a', '#e5efe9'] },
  'MEETING C': { look: 'meet', floor: [0.72, 0.76, 0.86], wall: '#46689b', rug: ['#46689b', '#d9e2ee'] },
  'MEETING D': { look: 'east', floor: [0.8, 0.77, 0.7], rug: ['#d79a35', '#fff3d6'] },
  'MEETING E': { look: 'west', floor: [0.72, 0.8, 0.77], rug: ['#2f8f8a', '#e5efe9'] },
};
const LOBBY = { look: 'lobby', floor: [1, 1, 1], wall: '#ff6b4e', rug: ['#3d7f86', '#f0ead9'] };
export function roomAt(rooms, x, y) {
  return (rooms || []).find((r) => x > r.x0 && x < r.x1 && y > r.y0 && y < r.y1) || null;
}
const styleOf = (room) => ({ ...LOBBY, ...(room ? { rug: STYLE['MEETING A'].rug, ...STYLE[room.name] } : null) });
export const lookAt = (rooms, x, y) => (rooms && rooms.length ? styleOf(roomAt(rooms, x, y)).look : 'west');

// ---------------------------------------------------------------- floors ----
// [file, world units per repeat, colour, how much of the scan's own light and dark is kept]
const FLOOR_FILES = { carpet: ['carpet', 300, 0xdcdfe0, 0.4], wood: ['wood', 270, 0xd2c0a8, 0.42], tile: ['tile', 230, 0xe9e8e4, 0.2], metal: ['metal', 220, 0xa9b4c4, 0.42] };
export async function loadFloorTextures() {
  const tl = new THREE.TextureLoader(), out = {};
  await Promise.all(Object.entries(FLOOR_FILES).map(async ([k, [file]]) => {
    let map = null, mean = 1;
    try {
      map = await tl.loadAsync('./assets/textures/' + file + '_color.jpg');
      const c = document.createElement('canvas');
      c.width = c.height = 16;
      const ctx = c.getContext('2d', { willReadFrequently: true });
      ctx.drawImage(map.image, 0, 0, 16, 16);
      const d = ctx.getImageData(0, 0, 16, 16).data;
      let sum = 0;
      for (let i = 0; i < d.length; i += 4) sum += ((d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11) / 255) ** 2.2;
      mean = Math.max(0.02, sum / 256);
      map.colorSpace = THREE.SRGBColorSpace;
      map.wrapS = map.wrapT = THREE.RepeatWrapping;
      map.anisotropy = 4;
    } catch (e) { map = null; /* a plain floor in the same colour */ }
    out[k] = { map, mean };
  }));
  return out;
}
// The scans only lend their texture: their colour is replaced, so floors match the palette, and one lookup in the
// baked light (rgb = light and room tint over 2, a = shade the sun would leave, used when real shadows are off).
function floorMaterial(kind, tex, bake, uniforms, vertexColors = false) {
  const [, size, tint, contrast] = FLOOR_FILES[kind];
  const m = new THREE.MeshLambertMaterial({ map: tex.map, color: vertexColors ? 0xffffff : tint, vertexColors });
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms, { bakeMap: { value: bake } });
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform vec2 bakeSize;\nvarying vec2 vBake;')
      .replace('#include <uv_vertex>', 'vBake = position.xz / bakeSize;\n#ifdef USE_MAP\nvMapUv = position.xz / ' + size.toFixed(1) + ';\n#endif');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform sampler2D bakeMap;\nuniform float bakeSun;\nvarying vec2 vBake;')
      .replace('#include <map_fragment>', '#ifdef USE_MAP\n float grain = dot( texture2D( map, vMapUv ).rgb, vec3( 0.3, 0.59, 0.11 ) ) / ' + tex.mean.toFixed(4) + ';\n diffuseColor.rgb *= mix( 1.0, grain, ' + contrast.toFixed(2) + ' );\n#endif\n' +
        ' vec4 bake = texture2D( bakeMap, vBake );\n diffuseColor.rgb *= bake.rgb * 2.0 * ( 1.0 - bake.a * bakeSun );')
      .replace('#include <color_fragment>', '#ifdef USE_COLOR_ALPHA\n diffuseColor.rgb *= vColor.rgb;\n#endif');
  };
  m.customProgramCacheKey = () => 'floor' + kind + tex.mean;
  return m;
}
function floorQuad(x0, z0, x1, z1, y, hex = '#ffffff') {
  const g = new THREE.PlaneGeometry(x1 - x0, z1 - z0);
  g.rotateX(-Math.PI / 2);
  g.translate((x0 + x1) / 2, y, (z0 + z1) / 2);
  return paint(g, hex, 0);
}

// --------------------------------------------------------------- the bake ----
const HEIGHT = { desk: 66, table: 62, conference: 62, sofa: 66, chair: 70, printer: 46, cooler: 104, coffee: 82, server: 144, plant: 72, toilet: 56, sink: 60, tv: 80, safe: 62, bookcase: 180, lamp: 40, trash: 45, coatrack: 60, fridge: 84, speaker: 100 };
const ROUND = new Set(['chair', 'plant', 'trash', 'lamp', 'coatrack']);
export function bakeFloor(world, props, rooms, objects, types, windows) {
  const w = 1024, h = Math.round((1024 * world.h) / world.w), kx = w / world.w, kz = h / world.h;
  const rgb = new Float32Array(w * h * 3), ao = new Float32Array(w * h), sun = new Float32Array(w * h), day = new Float32Array(w * h);
  const smooth = (a, b, v) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
  const region = (x0, z0, x1, z1, f) => {
    const i1 = Math.min(w, Math.ceil(x1 * kx)), j1 = Math.min(h, Math.ceil(z1 * kz));
    for (let j = Math.max(0, Math.floor(z0 * kz)); j < j1; j++) for (let i = Math.max(0, Math.floor(x0 * kx)); i < i1; i++) f(j * w + i, (i + 0.5) / kx, (j + 0.5) / kz);
  };
  // the tint and lamps of each room; corridors and the lobby keep the plain floor
  const lamp = (x0, z0, x1, z1, s, base) => {
    const nx = Math.max(1, Math.round((x1 - x0) / 440)), nz = Math.max(1, Math.round((z1 - z0) / 440));
    const px = (x1 - x0) / nx, pz = (z1 - z0) / nz;
    const L = s.light || [1.03, 1, 0.96], dim = s.dim || 1, F = s.floor || [1, 1, 1];
    region(x0, z0, x1, z1, (k, x, z) => {
      const u = ((x - x0) % px) / px - 0.5, v = ((z - z0) % pz) / pz - 0.5;
      const pool = 1 - smooth(0.05, 0.72, Math.hypot(u, v));
      for (let c = 0; c < 3; c++) rgb[k * 3 + c] = F[c] * L[c] * dim * (base + 0.24 * pool);
    });
  };
  lamp(0, 0, world.w, world.h, LOBBY, 0.92);
  for (const r of rooms) lamp(r.x0, r.y0, r.x1, r.y1, styleOf(r), 0.88);
  // darker along the foot of every wall
  const foot = (x0, z0, x1, z1, reach, k0) => region(x0 - reach, z0 - reach, x1 + reach, z1 + reach, (k, x, z) => {
    const d = Math.hypot(Math.max(x0 - x, 0, x - x1), Math.max(z0 - z, 0, z - z1));
    ao[k] = Math.max(ao[k], k0 * (1 - smooth(0, reach, d)));
  });
  for (const p of props) if (p.k === 'wall') {
    foot(p.x - p.w / 2, p.y - p.h / 2, p.x + p.w / 2, p.y + p.h / 2, p.opaque ? 70 : 42, p.opaque ? 0.42 : 0.3);
    if (p.opaque) cast(p.x, p.y, p.w / 2, p.h / 2, 0, 120, 0.8);
  }
  foot(-40, -40, world.w + 40, 0, 90, 0.42); foot(-40, 0, 0, world.h, 80, 0.4); foot(world.w, 0, world.w + 40, world.h, 80, 0.4); foot(0, world.h, world.w, world.h + 20, 50, 0.3);
  // a sun shadow is the footprint swept away from the light, softer the further it reaches
  function cast(cx, cz, hw, hd, rot, height, k0) {
    const cs = Math.cos(rot), sn = Math.sin(rot), steps = Math.ceil(height / 12), rad = Math.hypot(hw, hd) + 14;
    for (let s = 0; s <= steps; s++) {
      const t = s / steps, ox = cx + 0.44 * height * t, oz = cz - 0.4 * height * t, blur = 5 + 9 * t;
      region(ox - rad, oz - rad, ox + rad, oz + rad, (k, x, z) => {
        const dx = x - ox, dz = z - oz, lx = Math.abs(dx * cs - dz * sn) - hw, lz = Math.abs(dx * sn + dz * cs) - hd;
        const d = Math.max(lx, lz);
        if (d < blur) sun[k] = Math.max(sun[k], k0 * (1 - smooth(-blur, blur, d)));
      });
    }
  }
  for (const o of objects) {
    const t = types[o.type], height = HEIGHT[o.type];
    if (!t || !height) continue; // screens and laptops stand on desks
    const round = ROUND.has(o.type), legs = o.type === 'desk' || o.type === 'table' || o.type === 'conference';
    const hw = (round ? Math.max(t.w, t.h) : t.w) / 2, hd = round ? hw : t.h / 2, rot = o.rot || 0;
    const cs = Math.cos(rot), sn = Math.sin(rot), rad = Math.hypot(hw, hd) + 34;
    region(o.x - rad, o.y - rad, o.x + rad, o.y + rad, (k, x, z) => {
      const dx = x - o.x, dz = z - o.y;
      const lx = Math.abs(dx * cs - dz * sn) - hw, lz = Math.abs(dx * sn + dz * cs) - hd;
      const d = round ? Math.hypot(dx, dz) - hw : Math.max(lx, lz) > 0 ? Math.hypot(Math.max(lx, 0), Math.max(lz, 0)) : Math.max(lx, lz);
      ao[k] = Math.max(ao[k], (legs ? 0.5 : 0.56) * (1 - smooth(-14, 30, d)));
    });
    cast(o.x, o.y, hw * (round ? 0.7 : 0.94), hd * (round ? 0.7 : 0.9), rot, height, o.type === 'lamp' || o.type === 'coatrack' ? 0.4 : 0.85);
  }
  // daylight falls in from the north windows
  for (const [x, ww] of windows) region(x - ww, 0, x + ww + 160, 420, (k, px, pz) => {
    const c = x + pz * 0.22, side = 1 - smooth(ww * 0.36, ww * 0.5 + pz * 0.05, Math.abs(px - c));
    const mullion = 1 - 0.5 * (1 - smooth(3, 9, Math.abs(px - c)));
    day[k] = Math.max(day[k], side * mullion * smooth(20, 60, pz) * (1 - smooth(150, 400, pz)));
  });
  const data = new Uint8Array(w * h * 4);
  for (let k = 0; k < w * h; k++) {
    const shadeK = 1 - ao[k], d = day[k] * (1 - ao[k] * 0.8);
    data[k * 4] = Math.min(255, rgb[k * 3] * shadeK * (1 + 0.42 * d) * 127.5);
    data[k * 4 + 1] = Math.min(255, rgb[k * 3 + 1] * shadeK * (1 + 0.32 * d) * 127.5);
    data[k * 4 + 2] = Math.min(255, rgb[k * 3 + 2] * shadeK * (1 + 0.14 * d) * 127.5);
    data[k * 4 + 3] = Math.round(sun[k] * 255);
  }
  const t = new THREE.DataTexture(data, w, h, THREE.RGBAFormat);
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  return t;
}

// ------------------------------------------------------------- the building ----
export function buildOffice({ group, mats, floors, world, props, zones, rooms, objects, types }) {
  const CELL = 900, W = world.w, H = world.h;
  const buckets = new Map();
  const bucket = (x, z) => {
    const key = Math.floor(Math.max(0, Math.min(W - 1, x)) / CELL) + ':' + Math.floor(Math.max(0, Math.min(H - 1, z)) / CELL);
    let b = buckets.get(key);
    if (!b) buckets.set(key, (b = { body: [], glow: [], glass: [], print: [], sky: [] }));
    return b;
  };
  const add = (kind, x, z, ...list) => { const b = bucket(x, z)[kind]; for (const g of list) b.push(g.translate(x, 0, z)); };
  const pane = (w, h, hex, a, x, y, z, ry = 0) => plate(w, h, hex, x, y, z, 0, ry, 0, a);
  const print = (rect, w, h) => { const g = new THREE.PlaneGeometry(w, h); printUV(g, rect); return g; };
  const doors = [], rugs = [];

  for (const p of props) {
    if (p.k === 'rug') {
      const [field, border] = styleOf(roomAt(rooms, p.x, p.y)).rug;
      const q = (m, y, hex) => rugs.push(floorQuad(p.x - p.w / 2 + m, p.y - p.h / 2 + m, p.x + p.w / 2 - m, p.y + p.h / 2 - m, y, hex));
      q(0, 0.7, field); q(16, 0.95, border); q(22, 1.2, field); q(40, 1.45, shade(field, 1.12));
    } else if (p.k === 'stallDoor') {
      add('body', p.x, p.y, sbox(7, 168, 10, TRIM, -p.w / 2 - 3.5, 84), sbox(7, 168, 10, TRIM, p.w / 2 + 3.5, 84), sbox(p.w + 14, 6, 10, TRIM, 0, 168));
      const hinge = new THREE.Group();
      hinge.position.set(p.x - p.w / 2, 0, p.y);
      const mesh = new THREE.Mesh(merge([
        box(p.w - 4, 138, 6, styleOf(roomAt(rooms, p.x, p.y)).wall, p.w / 2, 88, 0, 0, 0, 0, SATIN),
        box(5, 16, 4, '#dce5eb', p.w - 16, 86, 6, 0, 0, 0, GLOSS), cyl(3.4, 3.4, 2, '#37d07a', p.w - 16, 106, 4, 10, Math.PI / 2),
      ]), mats.body);
      mesh.castShadow = mesh.receiveShadow = true;
      hinge.add(mesh);
      group.add(hinge);
      doors.push({ hinge, x: p.x, y: p.y });
    } else if (p.k === 'wall') {
      const horiz = p.w >= p.h, long = Math.max(p.w, p.h), thin = Math.min(p.w, p.h), ry = horiz ? 0 : Math.PI / 2;
      const along = (w, h, d, hex, o, y, gl) => (horiz ? sbox(w, h, d, hex, o, y, 0, 0, 0, 0, gl) : sbox(d, h, w, hex, 0, y, o, 0, 0, 0, gl));
      if (p.opaque) {
        // Solid walls that run across the view are cut down, so the room behind them stays visible.
        const cut = horiz ? 96 : thin < 20 ? 150 : 170;
        const accent = styleOf(roomAt(rooms, p.x + (horiz ? 0 : 20), p.y - (horiz ? 40 : 0))).wall;
        add('body', p.x, p.y, along(long, cut * 0.6, thin, mix(accent, '#ffffff', 0.45), 0, cut * 0.3), along(long, cut * 0.4, thin, WALL, 0, cut * 0.8), along(long + 2, 5, thin + 4, TRIM, 0, cut + 2.5));
        if (horiz) add('glass', p.x, p.y, pane(long, 80, '#dff1f2', 0.34, 0, cut + 45, 0));
        continue;
      }
      const top = 196;
      add('body', p.x, p.y, along(long + 2, 14, thin * 0.7, TRIM, 0, 7), along(long + 2, 6, 10, TRIM, 0, top, SATIN));
      const n = Math.max(1, Math.round(long / 220));
      for (let i = 0; i <= n; i++) add('body', p.x, p.y, along(5, top, 9, TRIM, -long / 2 + (i * long) / n, top / 2, SATIN));
      // clear glass, a frosted band at eye level and one slanted reflection per pane
      add('glass', p.x, p.y, pane(long, top - 16, '#bfe6ea', 0.1, 0, (top + 12) / 2, 0, ry), pane(long, 26, '#ffffff', 0.3, 0, 104, 0, ry), pane(long, 3, '#ffffff', 0.42, 0, 86, 0, ry));
      for (let i = 0; i < n; i++) {
        const g = pane(26, top - 18, '#ffffff', 0.1, 0, 0, 0), pos = g.attributes.position;
        for (let k = 0; k < 4; k++) pos.setX(k, pos.getX(k) + (pos.getY(k) > 0 ? 34 : -34));
        g.translate(-long / 2 + ((i + 0.5) * long) / n, (top + 12) / 2, 0);
        if (!horiz) g.rotateY(Math.PI / 2);
        add('glass', p.x, p.y, g);
      }
    }
  }

  // the outer walls: painted per room along the north side, cut low at the front
  const north = [...rooms.filter((r) => r.y0 === 0)].sort((a, b) => a.x0 - b.x0);
  const windows = [];
  let cursor = 0;
  const segs = [];
  for (const r of north) { if (r.x0 > cursor) segs.push([cursor, r.x0, null]); segs.push([r.x0, r.x1, r]); cursor = r.x1; }
  if (cursor < W) segs.push([cursor, W, null]);
  let posters = 0;
  for (const [x0, x1, room] of segs) {
    const st = styleOf(room), server = room && room.name === 'SERVER', hall = room && room.name === 'TOWN HALL', wc = room && room.name.startsWith('WC');
    for (let a = x0; a < x1; a += CELL) { // split per cell so culling still works
      const w = Math.min(CELL, x1 - a), cx = a + w / 2;
      add('body', cx, 1, sbox(w, N_HEIGHT, 60, server ? '#46566e' : WALL, 0, N_HEIGHT / 2, -31), sbox(w, 74, 2, server ? '#2b3950' : mix(st.wall, WALL, 0.12), 0, 37, 0), sbox(w, 3, 4, '#ffffff', 0, 75, 0), sbox(w, 9, 5, TRIM, 0, 4.5, 0));
    }
    if (server) { // cable trays and light strips instead of windows
      for (let x = x0 + 80; x < x1 - 40; x += 200) add('glow', x + 40, 1, lit(sbox(120, 5, 2, '#54e6ff', 0, 214, 3)), lit(sbox(120, 5, 2, '#54e6ff', 0, 96, 3)));
      add('body', (x0 + x1) / 2, 1, sbox(x1 - x0 - 40, 10, 16, TRIM, 0, 240, 10), sbox(x1 - x0 - 40, 4, 16, '#ffb02e', 0, 248, 10));
      continue;
    }
    const step = wc ? 160 : 480, ww = wc ? 100 : 270, wh = wc ? 56 : 128, y = wc ? 196 : 168;
    const n = Math.max(1, Math.floor((x1 - x0) / step));
    for (let i = 0; i < n; i++) {
      const x = x0 + ((i + 0.5) * (x1 - x0)) / n;
      if (hall && Math.abs(x - 4230) < 330) continue; // the big screen hangs here
      if (!wc) windows.push([x, ww]);
      const sky = new THREE.PlaneGeometry(ww, wh), uv = sky.attributes.uv;
      for (let k = 0; k < 4; k++) uv.setXY(k, (x + (uv.getX(k) - 0.5) * ww) / 900, wc ? 0.55 + uv.getY(k) * 0.4 : uv.getY(k));
      add('sky', x, 1, sky.translate(0, y, 1));
      add('body', x, 1, sbox(ww + 14, 7, 8, '#ffffff', 0, y + wh / 2 + 3, 3), box(ww + 24, 6, 18, '#ffffff', 0, y - wh / 2 - 3, 8), sbox(7, wh, 8, '#ffffff', -ww / 2 - 3.5, y, 3), sbox(7, wh, 8, '#ffffff', ww / 2 + 3.5, y, 3));
      if (wc) continue;
      add('body', x, 1, sbox(5, wh, 5, '#ffffff', 0, y, 3), sbox(ww, 4, 4, '#ffffff', 0, y + 22, 3));
      // a rolled blind and pots on the sill
      add('body', x, 1, box(ww - 8, 22 + (i % 3) * 14, 3, mix(st.wall, '#ffffff', 0.55), 0, y + wh / 2 - 12 - (i % 3) * 7, 6, 0, 0, 0, MATTE));
      for (const dx of i % 2 ? [-90, 74] : [96]) {
        add('body', x, 1, turned([[0, 0], [6, 0], [8, 12], [7, 12], [0, 10]], i % 2 ? '#e58c6a' : '#ffffff', dx, y - wh / 2, 10, 9, SATIN));
        for (let k = 0; k < 5; k++) add('body', x, 1, leaf(15, 6, k % 2 ? '#58b36f' : '#3f9a5a', dx, y - wh / 2 + 10, 10, k * 1.26, 1.2, 1.5));
      }
      if (i < n - 1 && !hall) { // between two windows: a poster, a whiteboard or the safety record
        const mx = x + (x1 - x0) / n / 2, pick = posters++ % 4;
        if (pick === 1) add('print', mx, 1, print(PRINT.board, 150, 75).translate(0, 158, 4)), add('body', mx, 1, box(158, 83, 4, '#c3c9d1', 0, 158, 0.6), box(120, 3, 8, '#c3c9d1', 0, 116, 5));
        else if (pick === 3) add('print', mx, 1, print(PRINT.safety, 104, 69).translate(0, 166, 4)), add('body', mx, 1, box(110, 75, 4, TRIM, 0, 166, 0.6));
        else add('print', mx, 1, print(PRINT.posters[posters % 6], 82, 113).translate(0, 164, 4)), add('body', mx, 1, box(88, 119, 4, '#ffffff', 0, 164, 0.6));
      }
    }
  }
  if (world.bannerX) add('print', world.bannerX, 1, print(PRINT.banner, 620, 43.6).translate(0, 252, 5)), add('body', world.bannerX, 1, box(630, 52, 4, '#ffffff', 0, 252, 1.4));
  const clockAt = W / 2 - 640;
  add('body', clockAt, 1, cyl(25, 25, 5, TRIM, 0, 240, 3, 20, Math.PI / 2));
  const clock = new THREE.CircleGeometry(24, 24);
  printUV(clock, PRINT.clock);
  add('print', clockAt, 1, clock.translate(0, 240, 7));
  for (let z = 0; z < H; z += CELL) {
    const d = Math.min(CELL, H - z), cz = z + d / 2;
    for (const [x, s] of [[-1, -1], [W + 1, 1]]) {
      add('body', x, cz, sbox(60, 150, d, WALL, s * 30, 75, 0), sbox(3, 60, d, mix(x < 0 ? '#4fa39b' : '#e6b557', WALL, 0.25), -s * 0.5, 30, 0), sbox(64, 5, d, TRIM, s * 30, 152, 0), sbox(5, 9, d, TRIM, -s * 1.5, 4.5, 0));
    }
  }
  for (let x = 0; x < W; x += CELL) add('body', x + CELL / 2, H, sbox(CELL + 2, 30, 40, WALL, 0, 15, 20), sbox(CELL + 2, 4, 44, TRIM, 0, 32, 20));
  add('body', -1, 1, sbox(60, N_HEIGHT, 60, WALL, -30, N_HEIGHT / 2, -31)); add('body', W, 1, sbox(60, N_HEIGHT, 60, WALL, 30, N_HEIGHT / 2, -31));

  // the way out, in the west wall of the lobby
  let exit = null;
  if (world.exit) {
    const e = world.exit, ey = (e.y0 + e.y1) / 2, dw = e.y1 - e.y0;
    add('body', 2, ey, sbox(9, 124, 9, '#ffffff', 2, 62, -dw / 2 - 5), sbox(9, 124, 9, '#ffffff', 2, 62, dw / 2 + 5), sbox(9, 9, dw + 19, '#ffffff', 2, 124, 0), sbox(3, 118, 4, TRIM, 3, 59, 0), box(4, 5, dw * 0.36, '#dce5eb', 6, 56, -dw * 0.24, 0, 0, 0, GLOSS), box(4, 5, dw * 0.36, '#dce5eb', 6, 56, dw * 0.24, 0, 0, 0, GLOSS));
    add('glow', 2, ey, lit(sbox(2, 118, dw, '#5fd79a', 0.6, 59, 0)));
    // The camera looks from the south, so the sign hangs across the corridor, facing it, just north of the door.
    add('print', 130, e.y0 - 14, print(PRINT.exit, 176, 44).translate(0, 108, 0));
    add('body', 130, e.y0 - 14, box(184, 52, 4, '#ffffff', 0, 108, -3), sbox(2, 40, 2, TRIM, -70, 152, -3), sbox(2, 40, 2, TRIM, 70, 152, -3));
    const mat = print(PRINT.mat, dw, 100).rotateX(-Math.PI / 2).rotateY(Math.PI / 2); // reads from the room to the door
    exit = new THREE.Mesh(mat, mats.print);
    exit.position.set(76, 1.8, ey);
    exit.receiveShadow = true;
    group.add(exit);
  }

  const layers = [['body', mats.body, true], ['glow', mats.screen, false], ['print', mats.print, false], ['sky', mats.sky, false], ['glass', mats.glass, false]];
  for (const b of buckets.values()) for (const [kind, mat, solid] of layers) {
    if (!b[kind].length) continue;
    const geo = solid ? bakeAO(merge(b[kind]), 60, 0.82) : mergeGeometries(b[kind], false);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.castShadow = mesh.receiveShadow = solid;
    if (kind === 'glass') mesh.renderOrder = 2;
    mesh.matrixAutoUpdate = false;
    group.add(mesh);
  }

  // floors: one mesh per material, all reading the same baked light
  const bake = bakeFloor(world, props, rooms, objects, types, windows);
  const uniforms = { bakeSize: { value: new THREE.Vector2(W, H) }, bakeSun: { value: 0 } };
  const floorMesh = (list, kind, colored) => {
    if (!list.length) return;
    const m = new THREE.Mesh(merge(list), floorMaterial(kind, floors[kind], bake, uniforms, colored));
    m.receiveShadow = true;
    m.matrixAutoUpdate = false;
    group.add(m);
  };
  floorMesh([floorQuad(0, 0, W, H, 0)], 'carpet');
  for (const k of ['wood', 'tile', 'metal']) floorMesh(zones.filter((z) => z.k === k).map((z) => floorQuad(z.x0, z.y0, z.x1, z.y1, 0.4)), k);
  floorMesh(rugs, 'carpet', true);
  return { doors, uniforms };
}
export { makeSkyline, makePrints };
