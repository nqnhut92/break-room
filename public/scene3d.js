// The three.js scene. game.js owns the game state and the network; this module turns that state into pictures. World
// coordinates are (x, y) on the ground; in 3D, x stays x and the world's y becomes z (so "down" on the map is towards
// the camera). The parts live next door: geometry3d.js (shapes and the lit material), furniture3d.js (everything
// breakable), characters3d.js (people), office3d.js (the building and its baked floor light), screens3d.js (what
// screens, posters and windows show). Here: the camera, lights, animation, effects and the frame.

import * as THREE from 'three';
import { RoomEnvironment } from './vendor/jsm/environments/RoomEnvironment.js';
import { box, cyl, sph, ell, merge, seeded, makeBodyMaterial } from './geometry3d.js';
import { makeScreenAtlas, makeScreenMaterial, canvasTexture, withCell, cellOffset, SCREEN, UI_FONT } from './screens3d.js';
import { buildModel, lift, PICK, ELECTRONIC, WRECK_VARIANTS, wreckVariant, idNoise, standsOn, wreckSurfaceAt } from './furniture3d.js';
import { buildOffice, loadFloorTextures, lookAt, makeSkyline, makePrints } from './office3d.js';
import { makeCharacter, hammerGeometry, cupGeometry, taserGeometry, caneGeometry, shockGeometry } from './characters3d.js';
import { ROLE_BY_ID } from './roles.js?v=179428406916';

const NO_SHADOW_ON_TOUCH = new Set(['monitor', 'laptop', 'trash']);
const wreckHash = (id) => { let h = Math.imul(id + 17, 0x45d9f3b); h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d); return (h ^ (h >>> 13)) >>> 0; };
const BOSS_SCALE = 1.42; // imposing executive boss (~1.42x player height, authoritative without being giant)

const _hand = new THREE.Vector3();
const _heldCup = new THREE.Quaternion(); // the cup stays upright
const _heldTaser = new THREE.Quaternion().setFromEuler(new THREE.Euler(1.3, 0, 0)); // the gun's barrel points forward and a little up
const _heldCane = new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.1, 0, 0.09));
const _qa = new THREE.Quaternion();

const MARK_KIND = { cooler: 'water', toilet: 'water', sink: 'water', fridge: 'water', plant: 'soil' }; // electronics scorch, the rest dust
const MARK_KINDS = ['scorch', 'water', 'soil', 'dust'];
// Irregular soft blobs in one atlas, one cell per mark kind; drawn once, no image files.
// The floor-mark atlas, one cell per kind, painted pixel by pixel (see makeAlphaTexture for why not a canvas):
// soft blobs layered "over" each other, wet highlights on water and soot streaks on scorch. Returns RGBA bytes,
// row 0 at v = 0.
function paintMarks(w, h) {
  const px = new Float32Array(w * h * 4); // straight colour 0..255 and alpha 0..1
  const over = (i, j, r, g, b, a) => {
    if (a <= 0 || i < 0 || j < 0 || i >= w || j >= h) return;
    const k = (j * w + i) * 4, da = px[k + 3], oa = a + da * (1 - a);
    for (let c = 0; c < 3; c++) px[k + c] = ([r, g, b][c] * a + px[k + c] * da * (1 - a)) / oa;
    px[k + 3] = oa;
  };
  // a radial gradient like canvas: alpha stops [[t, a], ...] over the radius, drawn inside the cell [x0, x1)
  const blob = (x, y, rad, [r, g, b], stops, x0, x1) => {
    for (let j = Math.max(0, Math.floor(y - rad)); j < Math.min(h, Math.ceil(y + rad)); j++) {
      for (let i = Math.max(x0, Math.floor(x - rad)); i < Math.min(x1, Math.ceil(x + rad)); i++) {
        const t = Math.hypot(i + 0.5 - x, j + 0.5 - y) / rad;
        if (t >= 1) continue;
        let n = 1;
        while (stops[n][0] < t) n++;
        const [t0, a0] = stops[n - 1], [t1, a1] = stops[n];
        over(i, j, r, g, b, a0 + ((a1 - a0) * (t - t0)) / (t1 - t0));
      }
    }
  };
  // a 2px streak with a soft edge
  const line = (ax, ay, bx, by, [r, g, b], a) => {
    const dx = bx - ax, dy = by - ay, len2 = dx * dx + dy * dy;
    for (let j = Math.floor(Math.min(ay, by) - 2); j <= Math.ceil(Math.max(ay, by) + 2); j++) {
      for (let i = Math.floor(Math.min(ax, bx) - 2); i <= Math.ceil(Math.max(ax, bx) + 2); i++) {
        const cx = i + 0.5, cy = j + 0.5;
        const t = Math.max(0, Math.min(1, ((cx - ax) * dx + (cy - ay) * dy) / len2));
        const d = Math.hypot(cx - ax - dx * t, cy - ay - dy * t);
        over(i, j, r, g, b, a * Math.max(0, Math.min(1, 1.5 - d)));
      }
    }
  };
  const cell = w / MARK_KINDS.length;
  const rnd = seeded(4242);
  const style = {
    scorch: [[24, 18, 15, 0.8], 7],
    water: [[118, 168, 214, 0.5], 5],
    soil: [[74, 48, 30, 0.85], 9],
    dust: [[150, 140, 128, 0.42], 8],
  };
  MARK_KINDS.forEach((k, i) => {
    const [[cr, cg, cb, ca], blobs] = style[k];
    const ox = i * cell;
    for (let b = 0; b < blobs; b++) {
      const x = ox + cell / 2 + (rnd() - 0.5) * cell * 0.35;
      const y = h / 2 + (rnd() - 0.5) * h * 0.35;
      const rad = cell * (0.16 + rnd() * 0.16);
      blob(x, y, rad, [cr, cg, cb], [[0, ca * 0.7], [0.6, ca * 0.35], [1, 0]], ox, ox + cell);
    }
    if (k === 'water') { // a few highlights so it reads as wet
      for (let s = 0; s < 3; s++) {
        const x = ox + cell / 2 + (rnd() - 0.5) * cell * 0.3;
        const y = h / 2 + (rnd() - 0.5) * h * 0.3;
        blob(x, y, cell * 0.07, [235, 245, 255], [[0, 0.55], [1, 0]], ox, ox + cell);
      }
    }
    if (k === 'scorch') { // soot streaks
      for (let s = 0; s < 9; s++) {
        const a = rnd() * Math.PI * 2;
        const far = 0.25 + rnd() * 0.17;
        line(ox + cell / 2 + Math.cos(a) * cell * 0.08, h / 2 + Math.sin(a) * h * 0.08,
          ox + cell / 2 + Math.cos(a) * cell * far, h / 2 + Math.sin(a) * h * far, [10, 8, 7], 0.45);
      }
    }
  });
  const out = new Uint8Array(w * h * 4);
  for (let k = 0; k < out.length; k += 4) {
    out[k] = px[k]; out[k + 1] = px[k + 1]; out[k + 2] = px[k + 2];
    out[k + 3] = Math.round(px[k + 3] * 255);
  }
  return out;
}
// A texture computed pixel by pixel: alpha(u, v) over a constant colour, u and v in 0..1 at texel centres, v = 0 the
// first row. For soft floor overlays, not canvas gradients: Safari dithers canvas gradients, and where alpha is
// nearly zero the upload's un-premultiply turns that noise into coloured specks across the floor (iPad and iPhone).
function makeAlphaTexture(w, h, rgb, alpha) {
  const data = new Uint8Array(w * h * 4);
  for (let j = 0; j < h; j++) {
    for (let i = 0; i < w; i++) {
      const k = (j * w + i) * 4;
      data[k] = rgb[0]; data[k + 1] = rgb[1]; data[k + 2] = rgb[2];
      data[k + 3] = Math.round(255 * Math.min(1, Math.max(0, alpha((i + 0.5) / w, (j + 0.5) / h))));
    }
  }
  return makePixelTexture(w, h, data);
}
function makePixelTexture(w, h, data) {
  const t = new THREE.DataTexture(data, w, h, THREE.RGBAFormat);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}

function soft(ctx, w, h, stops) {
  const g = ctx.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
  for (const [o, c] of stops) g.addColorStop(o, c);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
}

export function createScene3D(canvas, labelsEl, hooks = {}) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  const coarse = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, coarse ? 1.5 : 2));
  renderer.shadowMap.enabled = !coarse;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.toneMappingExposure = 1.0;

  const scene = new THREE.Scene();
  const BG = 0xb9cfd6;
  scene.background = new THREE.Color(BG);
  scene.fog = new THREE.Fog(BG, 2200, 5200);
  // soft image-based light from a built-in studio room: reflections and gentler shading everywhere
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environment = envTex;
  scene.environmentIntensity = 0.35;

  const camera = new THREE.PerspectiveCamera(40, 1, 20, 7000);
  // The starting view scales with the height of the game in CSS pixels.
  // Tuned closer (~380-450 on phone) so anime humanoid proportions, outfits, and 3D details are prominent and clear.
  const ZOOM_STEPS = 5;
  const zoomRange = h => {
    const start = Math.round(Math.min(1000, Math.max(380, 0.48 * (280 + 1.1 * h))));
    const min = Math.round(start * 0.45);
    const max = Math.min(2600, Math.max(2100, Math.round(start * 3.5)));
    return { min, max, start };
  };
  let zoomMin, zoomMax, zoomStart;
  ({ min: zoomMin, max: zoomMax, start: zoomStart } = zoomRange(window.innerHeight || 600));
  const cam = { x: 0, z: 0, dist: zoomStart, pitch: 0.58, ready: false };
  let quality = 'high';
  const motionMQ = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)');
  let calm = !!(motionMQ && motionMQ.matches); // no screen shake or trembling for people who asked for less motion
  motionMQ?.addEventListener?.('change', () => { calm = motionMQ.matches; });
  let zoomChosen = false; // until the player zooms, the start view follows window size changes
  try {
    const saved = Number(localStorage.getItem('br-zoom-v4'));
    if (saved > 0) { cam.dist = Math.min(zoomMax, Math.max(zoomMin, saved)); zoomChosen = true; } // the player's own choice
  } catch (e) { /* ignore */ }
  let shadowR = 900;

  // Late-afternoon light: a warm sun from the front left, a cool sky, and a warm bounce off the floor.
  const hemi = new THREE.HemisphereLight(0xe6f1ff, 0xc9a98a, 1.5);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xffe9cc, 2.3);
  sun.castShadow = !coarse;
  sun.shadow.mapSize.set(coarse ? 1024 : 2048, coarse ? 1024 : 2048);
  const sc = sun.shadow.camera;
  sc.left = -900; sc.right = 900; sc.top = 900; sc.bottom = -900; sc.near = 100; sc.far = 2600;
  sun.shadow.bias = -0.0006;
  sun.shadow.normalBias = 1.5;
  scene.add(sun, sun.target);

  const bodyMat = makeBodyMaterial();
  const screenMat = makeScreenMaterial(makeScreenAtlas());
  // Flat two-sided see-through things say forceSinglePass: three.js otherwise draws them twice, back then front, with a
  // shader each, and re-checks the material both times on every frame.
  const glassMat = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true }); // vertex alpha = opacity
  const pickMat = new THREE.MeshBasicMaterial({ visible: false });
  // floor marks under wrecks: lit like the floor, drawn over it without writing depth
  const markTex = makePixelTexture(512, 128, paintMarks(512, 128));
  const markMat = new THREE.MeshLambertMaterial({
    map: markTex, transparent: true, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true, // mirrored marks show their back
    polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -4,
  });
  const markGeos = {};
  function markGeometry(kind) {
    if (markGeos[kind]) return markGeos[kind];
    const g = new THREE.PlaneGeometry(1, 1);
    const i = MARK_KINDS.indexOf(kind);
    const uv = g.attributes.uv;
    for (let k = 0; k < uv.count; k++) uv.setX(k, (i + uv.getX(k)) / MARK_KINDS.length);
    return (markGeos[kind] = g);
  }

  const staticGroup = new THREE.Group();
  scene.add(staticGroup);
  let built = false;
  let loaded = false;
  let pendingBuild = null;
  let floorTextures = null;
  let roomList = [];
  let world = { w: 3840, h: 2160 };
  let stallDoors = [];
  let floorUniforms = null;

  // The office is built on the first frame that has its furniture: the floor's baked light needs both.
  function buildNow(w, props, zones, rooms, objects, types) {
    built = true;
    world = w;
    const office = buildOffice({
      group: staticGroup, floors: floorTextures, world, props, zones, rooms, objects, types,
      mats: { body: bodyMat, screen: screenMat, glass: glassMat, print: new THREE.MeshLambertMaterial({ map: makePrints() }), sky: new THREE.MeshBasicMaterial({ map: makeSkyline(), color: 0xf4f4f4 }) },
    });
    stallDoors = office.doors;
    floorUniforms = office.uniforms;
    floorUniforms.bakeSun.value = quality === 'low' ? 0.42 : 0;
  }
  const ready = loadFloorTextures().then((t) => { floorTextures = t; loaded = true; });
  function build(w, props, zones, rooms = []) {
    if (built || pendingBuild) return;
    pendingBuild = [w, props, zones, rooms];
    roomList = rooms;
  }

  // ---- VKL -----------------------------------------------------------
  // One big character drawn with the same rig as the players (a cloned model with its own skin and a crown), plus
  // the red circle that shows where the next punch will land.
  // how far a wind-up has come, held just before the end until the server's strike arrives
  const windProgress = (w) => { const t = Math.min(1, Math.max(0, (performance.now() - w.t0) / (w.ms * 0.7))); return t * t * (3 - 2 * t); };
  let bossRig = null;
  let windMesh = null;
  function updateBoss(dt, S) {
    const b = S.boss;
    if (!b || !b.pl) {
      if (bossRig) bossRig.g.visible = false;
      if (windMesh) windMesh.visible = false;
      return;
    }
    if (!bossRig) {
      bossRig = makePlayer(b.pl);
      bossRig.g.scale.setScalar(BOSS_SCALE);
      bossRig.hpb.classList.add('boss');
    }
    if (b.dead) {
      if (!bossRig.deadAt) bossRig.deadAt = performance.now();
    } else {
      bossRig.deadAt = 0;
    }
    const corpseLinger = b.dead && (performance.now() - bossRig.deadAt < 15000);
    bossRig.g.visible = !b.dead || corpseLinger;
    bossRig.label.classList.toggle('gone', !!b.dead);
    bossRig.label.classList.toggle('warn', !b.dead && !!b.wind); // "!" over the head while a strike is on its way
    const casting = !b.dead && b.cast && performance.now() < b.cast.until;
    bossRig.cast = casting || (b.wind && b.wind.skill === 'newProcess');
    bossRig.wind += ((casting ? 0.95 + Math.sin(time * 12) * 0.05 : b.wind && !b.dead ? windProgress(b.wind) : 0) - bossRig.wind) * (1 - Math.exp(-20 * dt));
    if (!b.dead) updatePlayer(bossRig, b.pl, dt, false, S);
    else if (corpseLinger) updatePlayer(bossRig, { ...b.pl, dead: true, hpFrac: 0, moving: false }, dt, false, S);
    updateElectricTarget(bossRig, bossRig.root, shockGeometry(), b.electricUntil);
    // the punch circle: an outline plus a disc that fills up until the fist lands
    // A wind-up the server cancelled (patrol over, duel) sends no strike: drop the circle once its time is up.
    if (b.wind && performance.now() - b.wind.t0 > b.wind.ms + 400) b.wind = null;
    const w = b.wind;
    if (!w || b.dead) {
      if (windMesh) windMesh.visible = false;
      return;
    }
    if (!windMesh) {
      windMesh = new THREE.Group();
      const outline = new THREE.Mesh(new THREE.RingGeometry(0.94, 1, 32), new THREE.MeshBasicMaterial({ color: 0xff3b2a, transparent: true, opacity: 0.9, depthWrite: false }));
      const base = new THREE.Mesh(new THREE.CircleGeometry(1, 32), new THREE.MeshBasicMaterial({ color: 0xff3b2a, transparent: true, opacity: 0.16, depthWrite: false }));
      const fill = new THREE.Mesh(new THREE.CircleGeometry(1, 32), new THREE.MeshBasicMaterial({ color: 0xff3b2a, transparent: true, opacity: 0.4, depthWrite: false }));
      for (const m of [base, fill, outline]) {
        m.rotation.x = -Math.PI / 2;
        windMesh.add(m);
      }
      windMesh.userData.fill = fill;
      windMesh.userData.base = base;
      windMesh.position.y = 1.6;
      scene.add(windMesh);
    }
    const t = Math.max(0, Math.min(1, (performance.now() - w.t0) / w.ms));
    for (const mesh of windMesh.children) mesh.material.color.setHex(w.skill === 'newProcess' ? 0xa86dff : 0xff3b2a);
    windMesh.visible = true;
    windMesh.position.x = w.x;
    windMesh.position.z = w.y;
    windMesh.scale.setScalar(w.r);
    windMesh.userData.fill.scale.setScalar(Math.max(0.02, t));
    windMesh.userData.fill.material.opacity = 0.3 + 0.35 * t;
  }

  const miniRigs = new Map();
  // Prof. K (S.profk) uses the same rig, walk and punch as the minis; he has no HP, so his bar stays hidden.
  const PROFK_SCALE = [1.20, 1.24, 1.20]; // between DMM and VKL
  function updateMinis(dt, S) {
    for (const [id, b] of S.profk ? [...S.minis, ['PROFK', S.profk]] : S.minis) {
      let rig = miniRigs.get(id);
      if (!rig) {
        rig = makePlayer(b.pl);
        // TML keeps a compact silhouette; DMM is broad despite its lower HP.
        if (id === 'PROFK') rig.g.scale.set(...PROFK_SCALE);
        else rig.g.scale.set(id === 'TML' ? 1.16 : 1.28, id === 'TML' ? 1.18 : 1.25, id === 'TML' ? 1.16 : 1.28);
        rig.hpb.classList.add('boss');
        const wind = new THREE.Group();
        const mat = new THREE.MeshBasicMaterial({ color: id === 'TML' ? 0xffa13d : id === 'PROFK' ? 0x2fd08e : 0xc87dff, transparent: true, opacity: 0.65, depthWrite: false });
        const ring = new THREE.Mesh(new THREE.RingGeometry(0.94, 1, 32), mat);
        const fill = new THREE.Mesh(new THREE.CircleGeometry(1, 32), mat.clone());
        ring.rotation.x = fill.rotation.x = -Math.PI / 2;
        fill.material.opacity = 0.22; wind.add(ring, fill); wind.position.y = 2; scene.add(wind);
        rig.miniWind = wind; rig.miniFill = fill;
        miniRigs.set(id, rig);
      }
      if (b.hp <= 0) {
        if (!rig.deadAt) rig.deadAt = performance.now();
      } else {
        rig.deadAt = 0;
      }
      const corpseLinger = b.hp <= 0 && (performance.now() - rig.deadAt < 15000);
      rig.g.visible = b.hp > 0 || corpseLinger;
      rig.label.classList.toggle('gone', b.hp <= 0);
      rig.label.classList.toggle('warn', b.hp > 0 && !!b.wind);
      if (b.hp > 0) {
        rig.wind += ((b.wind ? windProgress(b.wind) : 0) - rig.wind) * (1 - Math.exp(-22 * dt));
        updatePlayer(rig, b.pl, dt, false, S);
        updateElectricTarget(rig, rig.root, shockGeometry(), b.pl.electricUntil);
      } else if (corpseLinger) {
        updatePlayer(rig, { ...b.pl, dead: true, hpFrac: 0, moving: false }, dt, false, S);
      }
      if (b.wind && performance.now() - b.wind.t0 > b.wind.ms + 400) b.wind = null; // cancelled wind-up: no strike follows
      rig.miniWind.visible = !!b.wind && b.hp > 0;
      if (b.wind) {
        rig.miniWind.position.set(b.wind.x, 2, b.wind.y); rig.miniWind.scale.setScalar(b.wind.r);
        rig.miniFill.scale.setScalar(Math.max(0.02, Math.min(1, (performance.now() - b.wind.t0) / b.wind.ms)));
      }
    }
    for (const [id, rig] of miniRigs) if (id === 'PROFK' ? !S.profk : !S.minis.has(id)) {
      disposePlayer(rig);
      scene.remove(rig.miniWind);
      for (const m of rig.miniWind.children) { m.geometry.dispose(); m.material.dispose(); }
      miniRigs.delete(id);
    }
  }

  // Local visual feedback only: no stun or extra damage. Reuse each target's buffers.
  function updateElectricTarget(rig, parent, geometry, until) {
    const remaining = Math.max(0, ((until || 0) - performance.now()) / 1000);
    if (!remaining) {
      if (rig.electricFx) rig.electricFx.group.visible = false;
      return 0;
    }
    if (!rig.electricFx) {
      geometry.computeBoundingBox();
      const bounds = geometry.boundingBox;
      const center = bounds.getCenter(new THREE.Vector3());
      const size = bounds.getSize(new THREE.Vector3());
      const group = new THREE.Group();
      const outline = new THREE.LineSegments(new THREE.EdgesGeometry(geometry, 35),
        new THREE.LineBasicMaterial({ color: 0x78ecff, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
      const positions = new Float32Array(3 * 12 * 6);
      const arcGeo = new THREE.BufferGeometry();
      arcGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      const arcs = new THREE.LineSegments(arcGeo,
        new THREE.LineBasicMaterial({ color: 0xb18aff, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
      arcs.frustumCulled = false;
      group.add(outline, arcs);
      parent.add(group);
      rig.electricFx = { group, outline, arcs, positions, center, size };
    }
    const fx = rig.electricFx;
    fx.group.visible = true;
    fx.outline.material.opacity = Math.min(1, Math.max(0, remaining - 0.2) / 0.1);
    fx.arcs.material.opacity = Math.min(1, remaining / 0.2);
    let offset = 0;
    for (let ring = 0; ring < 3; ring++) {
      const height = fx.center.y + (ring - 1) * fx.size.y * 0.28;
      let px, py, pz;
      for (let i = 0; i <= 12; i++) {
        const angle = i / 12 * Math.PI * 2 + time * (ring % 2 ? -8 : 8);
        const x = fx.center.x + Math.cos(angle) * (fx.size.x / 2 + 4 + Math.random() * 5);
        const y = height + (Math.random() - 0.5) * 12;
        const z = fx.center.z + Math.sin(angle) * (fx.size.z / 2 + 4 + Math.random() * 5);
        if (i) {
          fx.positions.set([px, py, pz, x, y, z], offset);
          offset += 6;
        }
        px = x; py = y; pz = z;
      }
    }
    fx.arcs.geometry.attributes.position.needsUpdate = true;
    return Math.min(1, remaining / 0.3);
  }

  // ---- objects ------------------------------------------------------------
  const models = {};
  const rigs = new Map(); // object id -> rig
  const proxies = [];

  // A chair turns to face the nearest desk or table (the model's front is +z).
  const CHAIR_FRONT = 0;
  function faceNearestFurniture(group, o, types, all) {
    let best = null;
    let bd = Infinity;
    // desks and tables are objects (so they can be smashed), not props
    const rects = [];
    for (const d of all) {
      const t = types && types[d.type];
      if (t && (d.type === 'desk' || d.type === 'table' || d.type === 'conference')) rects.push({ x: d.x, y: d.y, w: t.w, h: t.h });
    }
    for (const p of rects) {
      const nx = Math.max(p.x - p.w / 2, Math.min(p.x + p.w / 2, o.x));
      const ny = Math.max(p.y - p.h / 2, Math.min(p.y + p.h / 2, o.y));
      const d = Math.hypot(nx - o.x, ny - o.y);
      if (d < bd) {
        bd = d;
        best = [nx, ny];
      }
    }
    if (best && bd < 160) group.rotation.y = Math.atan2(best[0] - o.x, best[1] - o.y) + CHAIR_FRONT;
    else if (o.rot) group.rotation.y = o.rot + CHAIR_FRONT;
  }

  function objectRig(o, types, all) {
    let rig = rigs.get(o.id);
    if (rig) return rig;
    // Meeting-room screens face the end of a conference table on the same axis.
    const largeScreen = o.screenScale || (o.type === 'tv' && all.some(d =>
      d.type === 'conference' && Math.abs(d.y - o.y) < 1 && Math.abs(d.x - o.x) < 650) ? 2 : 0);
    const desk = o.arm && all.find(d => d.itDesk && Math.abs(d.x - o.x) <= 30 && Math.abs(d.y - o.y) <= 5);
    const armSide = desk ? Math.sign((o.x - desk.x) * Math.cos(o.rot || 0)) : 1;
    const look = o.type === 'chair' || o.type === 'desk' || o.type === 'sofa' ? lookAt(roomList, o.x, o.y) : '';
    const variant = o.itDesk || o.type === 'plant' ? wreckVariant(o.id * 7 + 3) : 0;
    const modelKey = [o.type, largeScreen, o.arm ? armSide : '', o.itDesk ? 'it' : '', look, variant].join(':');
    if (!models[modelKey]) models[modelKey] = buildModel(o.type, types, { largeScreen, arm: o.arm, itDesk: o.itDesk, armSide, look, variant });
    const mod = models[modelKey];
    const group = new THREE.Group();
    group.position.set(o.x, lift(o.type), o.y);
    // Untouched and damaged objects share bodyMat, so the renderer does not re-upload a full set of uniforms for each
    // draw (expensive in Safari, where every WebGL call crosses to another process). An object gets its own copy
    // (created once, kept) only while it flashes or is electrified; see updateObject.
    const body = new THREE.Mesh(mod.body, bodyMat);
    // On touch screens the small, numerous things (393 screens, laptops and bins) cast no real-time shadow: each one
    // is a draw in the shadow pass, which Safari on iPad/iPhone pays for. Bins keep their baked shade on the floor.
    body.castShadow = !(coarse && NO_SHADOW_ON_TOUCH.has(o.type));
    body.receiveShadow = true;
    group.add(body);
    // every screen shows something of its own; its id picks it, so all players see the same
    const pool = o.type === 'tv' ? SCREEN.tv : SCREEN.desk;
    const cell = largeScreen > 3 ? SCREEN.tv[2] : pool[wreckHash(o.id) % pool.length];
    let glow = null;
    if (mod.glow) {
      glow = new THREE.Mesh(mod.glow, screenMat); // the picture is set when the object leaves its batch
      group.add(glow);
    }
    const wreck = new THREE.Mesh(mod.body, bodyMat); // its own geometry is built the first time it breaks
    wreck.rotation.y = idNoise(o.id, 7) * (types[o.type].w > 100 ? 0.2 : 0.8);
    wreck.receiveShadow = true;
    wreck.castShadow = false; // flat rubble on the floor does not need real-time shadow draws
    wreck.visible = false;
    group.add(wreck);
    // a scorch, puddle, soil or dust mark on the floor under the wreck
    let mark = null;
    if (!lift(o.type)) {
      const t = types[o.type];
      mark = new THREE.Mesh(markGeometry(MARK_KIND[o.type] || (ELECTRONIC.has(o.type) ? 'scorch' : 'dust')), markMat);
      mark.rotation.set(-Math.PI / 2, 0, idNoise(o.id, 3) * 0.8);
      mark.scale.set(t.w * 1.3 * (o.id % 2 ? 1 : -1), t.h * 1.3, 1);
      mark.position.y = 2 + (o.id % 5) * 0.06; // overlapping marks never share a height
      mark.renderOrder = 1;
      mark.visible = false;
      group.add(mark);
    }
    // a screen or laptop knows the desk or table it stands on, and drops when that collapses
    let support = -1;
    if (lift(o.type)) {
      const s = all.find((d) => (d.type === 'desk' || d.type === 'table' || d.type === 'conference') && standsOn(o, d, types));
      if (s) support = s.id;
    }
    const pk = mod.pick || PICK[o.type] || [40, 40, 40];
    const proxy = new THREE.Mesh(new THREE.BoxGeometry(pk[0], pk[1], pk[2]), pickMat);
    proxy.position.y = pk[1] / 2;
    proxy.userData.objId = o.id;
    group.add(proxy);
    proxies.push(proxy);
    if (o.type === 'chair') faceNearestFurniture(group, o, types, all);
    else if (o.rot) group.rotation.y = o.rot;
    scene.add(group);
    rig = {
      group, body, glow, wreck, mark, support, y: lift(o.type), vy: 0, mat: null, proxy, o, barLift: largeScreen ? 158 : null,
      shown: null, modelKey, mod, cell, view: '', slot: null, batched: false, yaw: group.rotation.y, tall: pk[1], wide: Math.max(pk[0], pk[2]),
      veilTo: 0, kickT: 9, kickX: 0, kickZ: 0, kickK: 1, wreckT: 9, smokeFor: 0,
    };
    rigs.set(o.id, rig);
    return rig;
  }
  // which body and picture an object drawn by its own meshes shows: whole, or battered once half its health is gone
  const cellGeos = new Map();
  function dressObject(rig, view) {
    rig.view = view;
    rig.body.geometry = view === 'worn' ? rig.mod.battered() : rig.mod.body;
    if (!rig.glow) return;
    const cell = view === 'worn' ? SCREEN.crash[rig.o.id % 2] : rig.cell, key = rig.modelKey + '|' + cell;
    if (!cellGeos.has(key)) cellGeos.set(key, withCell(rig.mod.glow, cell));
    rig.glow.geometry = cellGeos.get(key);
  }

  // Untouched furniture is drawn in batches: one InstancedMesh per model and per 600-unit cell of the office holds
  // every idle copy (body and lit screen), so a view of 170 desks, chairs and screens costs a few dozen draws instead
  // of several per object, in both the picture and the shadow pass (each draw is a cross-process call in Safari). An
  // object leaves its batch and draws its own meshes while it is hit, damaged, electrified, falling, popping or
  // broken, and returns when it is whole and still again. The cells keep frustum culling useful.
  // Measured on an iPad (M4) in the lobby: high mode 51 → 60 FPS (333 → 157 draws, 222 → 86 shadow draws, script time
  // 10.5 → 6.2 ms a frame). Bigger cells mean fewer draws but more off-screen copies drawn: 900 tripled the triangles
  // of a phone view in safe mode, 300 cost more script time than it saved.
  const BATCH_CELL = 600;
  const HIDDEN = new THREE.Matrix4().makeScale(0, 0, 0);
  const batches = [];
  let batchesBuilt = false;
  function buildBatches() {
    batchesBuilt = true;
    const groups = new Map();
    for (const rig of rigs.values()) {
      const key = rig.modelKey + ':' + Math.floor(rig.o.x / BATCH_CELL) + ':' + Math.floor(rig.o.y / BATCH_CELL);
      let g = groups.get(key);
      if (!g) groups.set(key, (g = []));
      g.push(rig);
    }
    for (const list of groups.values()) {
      const first = list[0], mod = first.mod, n = list.length;
      const layer = (geo, mat, shadow) => {
        const m = new THREE.InstancedMesh(geo, mat, n);
        m.castShadow = shadow;
        m.receiveShadow = mat === bodyMat;
        m.matrixAutoUpdate = false;
        m.raycast = () => {}; // picking uses each object's proxy box
        scene.add(m);
        return m;
      };
      const batch = { body: layer(mod.body, bodyMat, first.body.castShadow), glow: first.glow ? layer(mod.glow, screenMat, false) : null };
      // the screens' picture travels as the instance colour (see makeScreenMaterial)
      if (batch.glow) batch.glow.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3);
      list.forEach((rig, i) => {
        rig.slot = { batch, i };
        rig.group.updateMatrix();
        batch.body.setMatrixAt(i, rig.group.matrix);
        if (batch.glow) { batch.glow.setMatrixAt(i, rig.group.matrix); batch.glow.instanceColor.setXY(i, ...cellOffset(rig.cell)); }
      });
      // bounds of every copy in place; hiding a copy later never needs them to grow
      for (const m of [batch.body, batch.glow]) if (m) { m.computeBoundingBox(); m.computeBoundingSphere(); }
      for (const rig of list) setBatched(rig, false);
      batches.push(batch);
    }
  }
  function setBatched(rig, on) {
    const { batch, i } = rig.slot;
    rig.batched = on;
    // A batched object also leaves the scene graph, so three.js does not walk and re-multiply the matrices of
    // ~1000 idle groups (five meshes each) every frame. Its pick box keeps the world matrix it had when it left.
    if (on) {
      rig.group.updateMatrixWorld(true);
      scene.remove(rig.group);
      batch.body.setMatrixAt(i, rig.group.matrix);
      if (batch.glow) batch.glow.setMatrixAt(i, rig.group.matrix);
    } else {
      if (!rig.group.parent) scene.add(rig.group);
      batch.body.setMatrixAt(i, HIDDEN);
      if (batch.glow) batch.glow.setMatrixAt(i, HIDDEN);
    }
    for (const m of [batch.body, batch.glow]) if (m) m.instanceMatrix.needsUpdate = true;
  }

  // The hammer lands: the object jolts away from the blow and springs back. Heavy things move less.
  const kickAxis = new THREE.Vector3(), kickQ = new THREE.Quaternion(), yawQ = new THREE.Quaternion(), UP = new THREE.Vector3(0, 1, 0);
  function fxHit(id, fromX, fromZ) {
    const rig = rigs.get(id);
    if (!rig) return;
    const dx = rig.o.x - fromX, dz = rig.o.y - fromZ, d = Math.hypot(dx, dz) || 1;
    const near = Math.min(d, rig.wide * 0.3); // the side that faces the blow
    fxImpact(rig.o.x - dx / d * near, rig.y + Math.min(rig.tall, 110) * 0.62, rig.o.y - dz / d * near, 46);
    rig.kickX = dx / d; rig.kickZ = dz / d; rig.kickT = 0;
    rig.kickK = Math.min(1, 60 / rig.wide);
  }
  // On breaking, the most recognisable parts of the thing itself fly off, from a small reused pool.
  const chunkPool = Array.from({ length: coarse ? 10 : 20 }, () => {
    const mesh = new THREE.Mesh(new THREE.BufferGeometry(), bodyMat);
    mesh.visible = false;
    scene.add(mesh);
    return { mesh, life: 0, vx: 0, vy: 0, vz: 0, sx: 0, sz: 0, r: 1 };
  });
  let chunkNext = 0;
  function throwChunks(rig) {
    const cs = Math.cos(rig.yaw), sn = Math.sin(rig.yaw);
    const recent = rig.kickT < 0.6;
    for (const c of rig.mod.chunks()) {
      const k = chunkPool[chunkNext];
      chunkNext = (chunkNext + 1) % chunkPool.length;
      const a = recent ? Math.atan2(rig.kickZ, rig.kickX) + rand(-0.9, 0.9) : rand(0, Math.PI * 2), v = rand(90, 230);
      k.mesh.geometry = c.geometry;
      k.mesh.position.set(rig.o.x + c.x * cs + c.z * sn, rig.group.position.y + c.y + 6, rig.o.y - c.x * sn + c.z * cs);
      k.mesh.rotation.set(0, rig.yaw, 0);
      k.mesh.scale.setScalar(1);
      k.mesh.visible = true;
      Object.assign(k, { life: rand(1.1, 1.6), vx: Math.cos(a) * v, vz: Math.sin(a) * v, vy: rand(230, 430), sx: rand(-9, 9), sz: rand(-9, 9), r: Math.min(12, c.r * 0.4) });
    }
  }
  function updateChunks(dt) {
    for (const k of chunkPool) {
      if (k.life <= 0) continue;
      k.life -= dt;
      const m = k.mesh;
      if (k.life <= 0) { m.visible = false; continue; }
      k.vy -= 1050 * dt;
      m.position.x += k.vx * dt; m.position.y += k.vy * dt; m.position.z += k.vz * dt;
      if (m.position.y < k.r) {
        m.position.y = k.r;
        k.vy = Math.abs(k.vy) > 60 ? k.vy * -0.36 : 0;
        k.vx *= 0.6; k.vz *= 0.6; k.sx *= 0.45; k.sz *= 0.45;
      }
      m.rotation.x += k.sx * dt; m.rotation.z += k.sz * dt;
      m.scale.setScalar(Math.min(1, k.life / 0.28));
    }
  }

  // A server rack, a bookcase or a fridge between the camera and our own character turns see-through, so a fight behind
  // it stays readable. Only those one or two pieces leave their batch for it.
  const veilBody = makeBodyMaterial(), veilGlow = makeScreenMaterial(screenMat.map);
  for (const m of [veilBody, veilGlow]) { m.transparent = true; m.opacity = 0.34; }
  function updateVeil(o, rig, me) {
    const dz = o.y - me.y;
    rig.veilTo = !o.broken && !me.dead && dz > 8 && dz < rig.tall * 1.35 && Math.abs(o.x - me.x) < rig.wide / 2 + 26 ? 1 : 0;
  }
  function updateObject(o, dt, S, me) {
    const rig = objectRig(o, S.types, S.objects);
    if (rig.tall >= 85 && me) updateVeil(o, rig, me);
    // almost every object of the office, almost all the time: whole, still and drawn by its batch
    if (rig.batched && !o.broken && o.hp === o.hpMax && o.flash <= 0 && o.pop <= 0 && rig.kickT > 1 && !o.electricUntil && !rig.veilTo
      && (rig.support < 0 || !S.objects[rig.support]?.broken)) return;
    if (rig.shown !== o.broken) {
      if (o.broken) {
        rig.wreck.geometry = rig.mod.wreck(wreckVariant(o.id));
        rig.smokeFor = 0;
        if (rig.shown === false) { rig.wreckT = 0; rig.smokeFor = 9; throwChunks(rig); }
      } else if (rig.shown === true && Math.hypot(o.x - cam.x, o.y - cam.z) < cam.dist * 1.6) fxRepair(rig); // brand new again
      rig.shown = o.broken;
      rig.wreck.visible = o.broken;
      if (rig.mark) rig.mark.visible = o.broken;
      rig.proxy.userData.broken = o.broken;
    }
    if (rig.support >= 0) {
      // the desk under this screen collapsed: it falls with it, and stands up again when the desk is replaced
      const sup = S.objects[rig.support];
      const target = sup && sup.broken ? wreckSurfaceAt(rigs.get(sup.id), o.x, o.y) : lift(o.type);
      if (rig.y > target) {
        rig.vy -= 900 * dt;
        rig.y = Math.max(target, rig.y + rig.vy * dt);
      } else {
        rig.y = target;
        rig.vy = 0;
      }
    }
    const electric = updateElectricTarget(rig, rig.group, rig.body.geometry, o.electricUntil);
    if (!electric) o.electricUntil = 0;
    rig.kickT += dt;
    rig.wreckT += dt;
    // a damped spring: fast away from the blow, two small swings back
    const spring = rig.kickT < 0.7 && !o.broken ? Math.exp(-7 * rig.kickT) * Math.sin(30 * rig.kickT) * rig.kickK : 0;
    const buzz = electric > 0 ? (Math.random() - 0.5) * 4 * electric : 0;
    const dmg = 1 - o.hp / o.hpMax;
    // a replacement drops in from above, stretches, and settles (bins stand under desks: they only stretch)
    const pop = o.pop > 0 ? o.pop : 0, land = 1 - pop;
    const drop = pop > 0 && o.type !== 'trash' ? 90 * Math.max(0, 1 - land / 0.45) ** 2 : 0;
    const settle = pop > 0 && land > 0.45 ? Math.sin((land - 0.45) * 17) * Math.exp(-(land - 0.45) * 7) * 0.2 : 0;
    const squash = o.broken ? 1 + 0.5 * Math.exp(-rig.wreckT * 13) * Math.cos(rig.wreckT * 26) : 1 - Math.abs(spring) * 0.16 - settle;
    const wide = o.broken ? 1 : 1 + settle * 0.5;
    rig.group.position.set(o.x + rig.kickX * spring * 11 + buzz, rig.y + drop, o.y + rig.kickZ * spring * 11 + buzz);
    rig.group.scale.set(wide, squash, wide);
    yawQ.setFromAxisAngle(UP, rig.yaw);
    // damaged things stand a little crooked; a wreck lies flat on the floor
    kickQ.setFromAxisAngle(kickAxis.set(rig.kickZ, 0, -rig.kickX), spring * Math.min(0.3, 16 / rig.tall));
    rig.group.quaternion.copy(kickQ).multiply(yawQ);
    if (!o.broken && dmg > 0) rig.group.quaternion.multiply(kickQ.setFromAxisAngle(kickAxis.set(0, 0, 1), dmg * 0.055 * (o.id % 2 ? 1 : -1) * Math.min(1, 80 / rig.wide)));
    if (!o.broken && (o.flash > 0 || electric > 0)) {
      if (!rig.mat) rig.mat = makeBodyMaterial();
      rig.body.material = rig.mat;
      const f = o.flash * o.flash;
      rig.mat.emissive.setRGB(f * 0.75 + electric * 0.18, f * 0.68 + electric * 0.3, f * 0.55 + electric * 0.65);
    } else rig.body.material = rig.veilTo ? veilBody : bodyMat;
    if (rig.glow) rig.glow.material = rig.veilTo ? veilGlow : screenMat;
    // whole and still: drawn by its batch; otherwise by its own meshes
    const idle = !o.broken && !rig.veilTo && dmg <= 0 && o.flash <= 0 && electric <= 0 && pop <= 0 && rig.kickT > 0.7 && rig.vy === 0 && rig.y === lift(o.type);
    if (rig.slot && idle !== rig.batched) {
      if (idle) { rig.group.scale.setScalar(1); rig.group.position.set(o.x, rig.y, o.y); rig.group.quaternion.copy(yawQ); }
      setBatched(rig, idle);
    }
    const own = !o.broken && !rig.batched;
    if (own) { const view = dmg >= 0.4 ? 'worn' : 'whole'; if (rig.view !== view) dressObject(rig, view); }
    rig.body.visible = own;
    if (rig.glow) rig.glow.visible = own;
    if (rig.smokeFor > 0 && o.broken && ELECTRONIC.has(o.type)) {
      rig.smokeFor -= dt;
      o.smokeT -= dt;
      if (o.smokeT <= 0) {
        fxSmoke(o.x, rig.group.position.y + 16, o.y);
        o.smokeT = rand(0.3, 0.7) * (rig.smokeFor < 4 ? 2 : 1);
      }
    }
  }

  const snakeRigs = new Map();
  const snakeGeometries = new Map();
  const snakeProxyGeo = new THREE.BoxGeometry(38, 30, 138);
  const snakeBarGeo = new THREE.BoxGeometry(28, 3, 2);
  const snakeBarMat = new THREE.MeshBasicMaterial({ color: 0x8af28a });
  const snakeBarBackMat = new THREE.MeshBasicMaterial({ color: 0x294834 });
  function makeSnake(s) {
    const red = s.variant === 'red';
    let snakeGeometry = snakeGeometries.get(red);
    if (!snakeGeometry) {
      // One tapered S-shaped body: no stacked round segments that read as a caterpillar.
      const curve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0, 13, 4), new THREE.Vector3(7, 9, -15),
        new THREE.Vector3(-9, 8, -39), new THREE.Vector3(9, 6, -65), new THREE.Vector3(0, 3, -92),
      ]);
      const positions = [], colors = [], indices = [], radial = 10, rings = 36;
      const skin = new THREE.Color(red ? '#d13d45' : '#3da85c'), belly = new THREE.Color(red ? '#ffbb9e' : '#c9e995');
      for (let i = 0; i <= rings; i++) {
        const t = i / rings, c = curve.getPoint(t), tangent = curve.getTangent(t);
        const side = new THREE.Vector3(tangent.z, 0, -tangent.x).normalize();
        const radius = 8.2 * Math.pow(1 - t, 0.65) + 0.35;
        for (let j = 0; j <= radial; j++) {
          const angle = j / radial * Math.PI * 2, lateral = Math.cos(angle) * radius;
          positions.push(c.x + side.x * lateral, c.y + Math.sin(angle) * radius * 0.72, c.z + side.z * lateral);
          const col = Math.sin(angle) < -0.2 ? belly : skin;
          colors.push(col.r, col.g, col.b, 0.6);
          if (i < rings && j < radial) {
            const a = i * (radial + 1) + j, b = a + radial + 1;
            indices.push(a, a + 1, b, a + 1, b + 1, b);
          }
        }
      }
      const body = new THREE.BufferGeometry();
      body.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
      body.setAttribute('color', new THREE.Float32BufferAttribute(colors, 4));
      body.setIndex(indices); body.computeVertexNormals();
      snakeGeometry = merge([
        body,
        ell(11, 6, 15, red ? '#ed5158' : '#50bc69', 0, 14, 14),
        ell(9, 2, 12, red ? '#ffd0b0' : '#d0eaa0', 0, 10, 17),
        // Small sideways eyes, narrow pupils, a low muzzle and a forked tongue.
        ell(2.8, 2.8, 3.2, '#ffd65c', -8, 18, 17), ell(2.8, 2.8, 3.2, '#ffd65c', 8, 18, 17),
        ell(0.8, 2.4, 1.2, '#142b22', -9, 18, 19), ell(0.8, 2.4, 1.2, '#142b22', 9, 18, 19),
        box(11, 0.8, 1, '#254a31', 0, 12, 28),
        box(1.4, 1, 10, '#eb586a', 0, 11, 32),
        box(1, 1, 6, '#eb586a', -1.7, 11, 38, 0, -0.5), box(1, 1, 6, '#eb586a', 1.7, 11, 38, 0, 0.5),
      ]);
      snakeGeometry.userData.rest = snakeGeometry.attributes.position.array.slice();
      snakeGeometries.set(red, snakeGeometry);
    }
    const group = new THREE.Group(), body = new THREE.Mesh(snakeGeometry, bodyMat);
    body.castShadow = true; body.receiveShadow = true; group.add(body);
    const proxy = new THREE.Mesh(snakeProxyGeo, pickMat);
    proxy.position.set(0, 15, -26); proxy.userData.snakeId = s.id; group.add(proxy);
    const back = new THREE.Mesh(snakeBarGeo, snakeBarBackMat), fill = new THREE.Mesh(snakeBarGeo, snakeBarMat);
    back.position.set(0, 38, 0); fill.position.set(0, 38, 1.5); group.add(back, fill);
    scene.add(group);
    return { group, body, proxy, fill, geometry: snakeGeometry };
  }
  function updateSnakes(dt, S) {
    for (const snakeGeometry of snakeGeometries.values()) {
      const position = snakeGeometry.attributes.position, rest = snakeGeometry.userData.rest;
      for (let i = 0; i < position.count; i++) {
        const z = rest[i * 3 + 2], weight = Math.max(0, -z / 92);
        position.array[i * 3] = rest[i * 3] + Math.sin(time * 8 + z * 0.09) * 4 * weight;
      }
      position.needsUpdate = true;
    }
    for (const [id, s] of S.snakes) {
      let rig = snakeRigs.get(id);
      if (!rig) { rig = makeSnake(s); snakeRigs.set(id, rig); }
      const k = Math.min(1, dt * 14);
      s.x += (s.tx - s.x) * k; s.y += (s.ty - s.y) * k;
      rig.group.position.set(s.x, 0, s.y);
      const diff = Math.atan2(Math.sin((s.d || 0) - rig.group.rotation.y), Math.cos((s.d || 0) - rig.group.rotation.y));
      rig.group.rotation.y += diff * k;
      rig.body.rotation.z = Math.sin(time * 8 + id) * 0.025;
      rig.fill.scale.x = Math.max(0, s.hp / 4);
      updateElectricTarget(rig, rig.group, rig.geometry, s.electricUntil);
    }
    for (const [id, rig] of snakeRigs) if (!S.snakes.has(id)) {
      scene.remove(rig.group);
      if (rig.electricFx) for (const mesh of [rig.electricFx.outline, rig.electricFx.arcs]) { mesh.geometry.dispose(); mesh.material.dispose(); }
      snakeRigs.delete(id);
    }
  }

  // ---- players ------------------------------------------------------------
  // People have their own copy of the lit material with a thin sky-coloured rim, so they stand out from a busy office;
  // the second one flashes for a moment when they are hurt.
  const charMat = makeBodyMaterial({ rim: 0.16 });
  const hurtMat = makeBodyMaterial({ rim: 0.16 });
  hurtMat.emissive.setRGB(0.5, 0.15, 0.1);
  const players = new Map();
  let localPlayerId = null;
  // a soft round shadow (computed: see makeAlphaTexture)
  const blobTex = makeAlphaTexture(64, 64, [18, 24, 34], (u, v) => {
    const t = Math.min(1, Math.max(0, (1 - Math.hypot(u - 0.5, v - 0.5) * 2) / 0.62));
    return t * t * (3 - 2 * t);
  });
  const held = (geometry, parent, x, y, z) => {
    const group = new THREE.Group(), mesh = new THREE.Mesh(geometry, bodyMat);
    mesh.castShadow = true;
    group.position.set(x, y, z);
    group.add(mesh);
    parent.add(group);
    return group;
  };

  function makePlayer(p) {
    const g = new THREE.Group();
    const { root, mesh, skeleton, bones } = makeCharacter(p, charMat);
    g.add(root);
    // what the right fist can hold; the left hand of VKL never lets go of his cane
    const hammer = held(hammerGeometry(), bones.handR, 1.4, -4.6, 0.6);
    const cup = held(cupGeometry(), bones.handR, 1.6, -4.8, 0.8);
    const taser = held(taserGeometry(), bones.handR, 1.4, -4.6, 0.8);
    cup.visible = taser.visible = false;
    hammer.visible = p.gender !== 'boss' && !p.mini;
    const cane = p.gender === 'boss' ? held(caneGeometry(), bones.foreL, -1.2, -17, 0.6) : null;

    const blob = new THREE.Mesh(
      new THREE.CircleGeometry(23, 20),
      new THREE.MeshBasicMaterial({ map: blobTex, transparent: true, opacity: 0.6, depthWrite: false }),
    );
    blob.rotation.x = -Math.PI / 2;
    blob.position.y = 3.4; // above the rugs and wreck marks, or they hide the ring and the shadow
    g.add(blob);

    const ring = new THREE.Mesh(
      new THREE.RingGeometry(22, 25.5, 32),
      new THREE.MeshBasicMaterial({ color: 0xff6b4e, transparent: true, opacity: 0.85, depthWrite: false }),
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 4;
    ring.visible = false;
    g.add(ring);

    const label = document.createElement('div');
    label.className = 'plabel';
    const bub = document.createElement('span'); // chat bubble, shown for a few seconds after a message
    bub.className = 'bub';
    const emo = document.createElement('span');
    emo.className = 'emo';
    const nm = document.createElement('span');
    nm.className = 'nm';
    nm.textContent = p.name;
    const bar = document.createElement('span'); // mana bar, only shown for our own player
    bar.className = 'mana';
    const fill = document.createElement('i');
    bar.appendChild(fill);
    const rl = document.createElement('span'); // company role under the name
    rl.className = 'rl';
    const hpb = document.createElement('span'); // health bar, shown once hurt (always for the boss)
    hpb.className = 'hpb';
    const hpf = document.createElement('i');
    hpb.appendChild(hpf);
    let hpt = null; // the boss's bar also shows the number
    if (p.gender === 'boss' || p.mini) {
      hpt = document.createElement('span');
      hpt.className = 'hpt';
      hpb.appendChild(hpt);
    }
    label.append(bub, emo, nm);
    if (p.gender === 'boss' || p.mini) {
      const motto = document.createElement('span');
      motto.className = 'boss-motto';
      motto.textContent = p.mini === 'TML' ? 'Tranh công, chối tội, đổ lỗi, thanh minh'
        : p.mini === 'DMM' ? 'Thiên hạ đệ nhất thái giám' : p.mini === 'PROFK' ? 'Ngon thì vô làm' : 'Mọi người nghĩ dì dẫy?';
      label.appendChild(motto);
    }
    label.append(rl, hpb, bar);
    labelsEl.appendChild(label);

    scene.add(g);
    return {
      g, root, mesh, skeleton, bones, hammer, cup, taser, cane, blob, ring, label, bub, emo, nm, rl, hpb, hpf, hpt, bar, fill,
      ownedMaterials: [blob.material, ring.material], lie: 0, lastHp: -1, walk: 0, lastRole: '', last: '', t: hashPhase(p.id), mv: 0, px: p.x, py: p.y, speed: 0, wind: 0,
    };
  }
  const hashPhase = (id) => (wreckHash(id | 0) % 1000) / 100; // people standing together do not breathe in step

  const eo = (t) => 1 - (1 - t) * (1 - t);
  const ei = (t) => t * t;
  const mixTo = (x, y, t) => x + (y - x) * t;
  const span = (t, a, b) => Math.min(1, Math.max(0, (t - a) / (b - a)));

  function updatePlayer(rig, p, dt, isMe, S) {
    const b = rig.bones, now = performance.now();
    const hurt = Math.max(0, Math.min(1, ((p.hitUntil || 0) - now) / 200));
    const tremble = hurt > 0 && !calm ? hurt * 4 : 0;
    rig.g.position.set(p.x + (Math.random() - 0.5) * tremble, p.fxLift || 0, p.y + (Math.random() - 0.5) * tremble);
    rig.mesh.material = hurt > 0.6 ? hurtMat : charMat;
    // face the heading smoothly
    const diff = Math.atan2(Math.sin(p.heading - rig.g.rotation.y), Math.cos(p.heading - rig.g.rotation.y));
    rig.g.rotation.y += diff * Math.min(1, dt * 14);

    // Steps follow the distance really covered, in body sizes: feet do not skate, a blocked walker stands still and
    // everything eases with `mv` (0 standing, 1 moving), so nothing snaps.
    const isVkl = p.gender === 'boss', boss = isVkl || !!p.mini, size = rig.g.scale.y;
    const moved = Math.hypot(p.x - rig.px, p.y - rig.py);
    rig.px = p.x; rig.py = p.y;
    const speedNow = dt > 0 && moved < 120 ? moved / dt / size : 0;
    rig.speed += (speedNow - rig.speed) * Math.min(1, dt * 12);
    rig.t += dt;
    rig.mv += ((p.moving && speedNow > 4 ? 1 : 0) - rig.mv) * Math.min(1, dt * 10);
    const mv = rig.mv, idle = 1 - mv, run = Math.min(1, rig.speed / 260);
    rig.walk += dt * mv * (isVkl ? Math.min(9, Math.max(4.6, rig.speed / 19)) : Math.min(14, Math.max(5.6, rig.speed / 29)));
    const breathe = Math.sin(rig.t * 2.2) * idle;
    const stride = (0.42 + 0.46 * run) * mv;
    let lean = (0.05 + 0.17 * run) * mv, twist, rootX = 0, rootY = 0, rootZ = 0;

    if (isVkl) {
      // His right knee is locked in a brace. The good leg takes a normal step; then the cane and the stiff leg go
      // forward together, the leg swings round in a small arc, and he drops onto it only briefly, leaning on the cane.
      const w = rig.walk + 0.55 * Math.sin(rig.walk); // lingers on the good leg, hurries over the bad one
      const s = Math.sin(w), c = Math.cos(w); // s > 0: good (left) leg forward; c > 0: good leg swinging
      const badSwing = Math.max(0, -c), badStance = Math.max(0, c);
      b.legL.rotation.set(-0.5 * s * mv, 0, 0.05 * idle);
      b.shinL.rotation.x = (0.1 + Math.max(0, c) * 0.85) * mv + 0.04;
      b.footL.rotation.x = -(b.legL.rotation.x + b.shinL.rotation.x) * 0.7;
      b.legR.rotation.set(0.33 * s * mv - 0.05 * idle, 0, -0.07 - 0.2 * badSwing * mv);
      b.shinR.rotation.x = 0.05;
      b.footR.rotation.x = -b.legR.rotation.x * 0.6;
      rootZ = (-0.13 * badStance + 0.05 * badSwing) * mv - 0.035 * idle;
      rootX = (2.6 * badStance - 1.6 * badSwing) * mv + idle;
      rootY = (badSwing * 1.6 - badStance * 2.6) * mv;
      twist = -0.12 * s * mv;
      b.armL.rotation.set(-0.12 + 0.36 * s * mv, 0, 0.2);
      b.foreL.rotation.set(-0.16 - 0.08 * badSwing * mv, 0, 0);
      b.head.rotation.set(0.04 * badStance * mv, -twist * 0.7, -rootZ * 0.6);
    } else {
      const s = Math.sin(rig.walk), c = Math.cos(rig.walk); // s > 0: left leg forward; c > 0: left leg swinging
      const leg = (thigh, shin, foot, fwd, swing, out) => {
        thigh.rotation.set(-stride * fwd - 0.1 * run * mv - 0.35 * run * Math.max(0, swing) * mv, out * 0.13 * idle, out * 0.05 * idle);
        shin.rotation.x = (0.14 + (0.55 + 1.0 * run) * Math.max(0, swing) + 0.22 * Math.max(0, -fwd)) * mv + 0.03;
        foot.rotation.x = -(thigh.rotation.x + shin.rotation.x) * 0.55 + 0.35 * Math.max(0, -fwd) * mv * run;
      };
      leg(b.legL, b.shinL, b.footL, s, c, 1);
      leg(b.legR, b.shinR, b.footR, -s, -c, -1);
      // weight goes from foot to foot when standing, the hips dip twice a cycle when moving
      const shift = Math.sin(rig.t * 0.8) * idle;
      rootX = shift * 0.9; rootZ = shift * 0.012 - s * 0.03 * mv;
      rootY = (Math.abs(c) * (2 + 3.4 * run) - 1.4) * mv;
      twist = -0.2 * s * mv;
      b.armL.rotation.set((stride * 1.05) * s + breathe * 0.03, 0, 0.11 + 0.02 * Math.sin(rig.t * 1.6) * idle + 0.06 * run * mv);
      b.foreL.rotation.set(-0.2 * idle - (0.45 + 0.85 * run) * mv, 0, 0);
      b.head.rotation.set(-lean * 0.55 + breathe * 0.02, -twist * 0.8 + Math.sin(rig.t * 0.55) * 0.12 * idle, -rootZ);
    }
    b.hair.rotation.set(-0.08 - 0.3 * run * mv + Math.sin(rig.walk * 2) * 0.16 * mv + breathe * 0.02, 0, -Math.sin(rig.walk) * 0.14 * mv);
    const sy = 1 + breathe * 0.012;
    b.torso.scale.set(1, sy, 1);

    // The right arm: a hammer is carried upright, wound up behind the back and slammed down in front, stays there for a
    // moment, then comes up again. arm, elbow and wrist angles add up to the direction of the handle.
    const skill = boss ? 'boss' : (isMe ? S.skill : p.skill) === 'milkTea' ? 'milkTea' : (isMe ? S.skill : p.skill) === 'electric' ? 'electric' : 'hammer';
    const armed = skill === 'hammer';
    const giantTarget = (p.ultUntil || 0) > now ? 3.2 : 1; // the ultimate: whatever is in the hand swells for a moment
    rig.giant = (rig.giant || 1) + (giantTarget - (rig.giant || 1)) * Math.min(1, dt * (giantTarget > 1 ? 14 : 6));
    rig.hammer.scale.setScalar(rig.giant); rig.cup.scale.setScalar(rig.giant); rig.taser.scale.setScalar(rig.giant);
    rig.hammer.visible = armed;
    const ph = p.swing > 0 ? 1 - p.swing : -1, pump = Math.sin(rig.walk) * mv;
    let arm, elbow, wrist = 0, out = -0.16, turn = 0, crouch = 0;
    let prop = null; // the direction a cup or stun gun keeps in the body's frame
    if (armed) {
      // at rest it lies over the shoulder, clear of the face
      const A0 = -0.42 - pump * 0.16 + breathe * 0.02, E0 = -1.98 + pump * 0.1, W0 = -0.36;
      arm = A0; elbow = E0; wrist = W0; out = -0.3;
      if (ph >= 0) {
        if (ph < 0.14) { // up and back, the body coils
          const t = eo(ph / 0.14);
          arm = mixTo(A0, -2.55, t); elbow = mixTo(E0, -1.35, t); wrist = mixTo(W0, -0.35, t); lean += -0.2 * t; turn = -0.42 * t; crouch = t;
        } else if (ph < 0.25) { // down, everything at once
          const t = ei((ph - 0.14) / 0.11);
          arm = mixTo(-2.55, -0.92, t); elbow = mixTo(-1.35, -0.12, t); wrist = mixTo(-0.35, 1.25, t); lean += mixTo(-0.2, 0.44, t); turn = mixTo(-0.42, 0.34, t); crouch = mixTo(1, 2.6, t);
        } else { // the blow lands and stays for a beat, with a small bounce, before the hammer comes back up
          const t = span(ph, 0.48, 1), e = t * t * (3 - 2 * t), bounce = Math.sin(span(ph, 0.25, 0.48) * Math.PI) * 0.16;
          arm = mixTo(-0.92 - bounce, A0, e); elbow = mixTo(-0.12, E0, e); wrist = mixTo(1.25 - bounce, W0, e); lean += 0.44 * (1 - e); turn = 0.34 * (1 - e); crouch = 2.6 * (1 - e);
        }
        out = mixTo(-0.3, -0.08, ph < 0.14 ? ph / 0.14 : 1 - span(ph, 0.6, 1));
      }
    } else if (skill === 'boss') {
      // A strike lands the moment the server sends it, so the fist is already at the target when `swing` starts; the
      // wind-up before it follows the warning circle (rig.wind).
      const w = rig.wind, hit = p.swing > 0 ? 1 - span(ph, 0.35, 1) ** 2 : 0;
      arm = -0.06 + pump * -0.5 - 2.35 * w - hit * 1.2; elbow = -0.28 - 0.5 * Math.abs(pump) - 1.15 * w * (1 - hit); wrist = 0;
      out = -0.12 - 0.25 * w; turn = -0.5 * w + 0.5 * hit; lean += -0.16 * w + 0.4 * hit; crouch = 1.5 * w + 2 * hit;
      if (p.mini === 'DMM' || rig.cast) { b.armL.rotation.x += -2.1 * w - hit * 1.1; b.foreL.rotation.x -= 0.8 * w * (1 - hit); turn *= 0.3; } // both fists
    } else if (skill === 'milkTea') {
      // the cup is carried in front of the chest; the throw winds up over the shoulder and snaps forward
      arm = -0.55; elbow = -1.45;
      if (ph >= 0) {
        if (ph < 0.3) { const t = eo(ph / 0.3); arm = mixTo(-0.55, -2.7, t); elbow = mixTo(-1.45, -0.9, t); lean += -0.18 * t; turn = -0.4 * t; }
        else if (ph < 0.45) { const t = ei((ph - 0.3) / 0.15); arm = mixTo(-2.7, -1.3, t); elbow = mixTo(-0.9, -0.1, t); lean += mixTo(-0.18, 0.3, t); turn = mixTo(-0.4, 0.4, t); }
        else { const t = eo((ph - 0.45) / 0.55); arm = mixTo(-1.3, -0.55, t); elbow = mixTo(-0.1, -1.45, t); lean += 0.3 * (1 - t); turn = 0.4 * (1 - t); }
      }
      prop = _heldCup;
    } else {
      // the stun gun points forward and jabs straight out
      arm = -0.4; elbow = -1.3;
      if (ph >= 0) {
        if (ph < 0.25) { const t = eo(ph / 0.25); arm = mixTo(-0.4, -0.05, t); elbow = mixTo(-1.3, -1.9, t); turn = -0.35 * t; }
        else if (ph < 0.45) { const t = ei((ph - 0.25) / 0.2); arm = mixTo(-0.05, -1.4, t); elbow = mixTo(-1.9, -0.08, t); lean += 0.24 * t; turn = mixTo(-0.35, 0.45, t); }
        else { const t = eo((ph - 0.45) / 0.55); arm = mixTo(-1.4, -0.4, t); elbow = mixTo(-0.08, -1.3, t); lean += 0.24 * (1 - t); turn = 0.45 * (1 - t); }
      }
      prop = _heldTaser;
    }
    if (hurt > 0) { lean -= 0.3 * hurt; b.head.rotation.x -= 0.2 * hurt; }
    b.armR.rotation.set(arm, 0, out);
    b.foreR.rotation.set(elbow, 0, 0);
    b.handR.rotation.set(wrist, 0, 0);
    b.torso.rotation.set(lean, twist + turn, 0);
    if (crouch > 0 && !isVkl) { // the knees give with the blow
      b.legL.rotation.x -= 0.09 * crouch; b.shinL.rotation.x += 0.17 * crouch; b.footL.rotation.x -= 0.08 * crouch;
      b.legR.rotation.x -= 0.03 * crouch; b.shinR.rotation.x += 0.15 * crouch; b.footR.rotation.x -= 0.12 * crouch;
      rootY -= 0.75 * crouch;
    }
    rig.root.position.set(rootX, rootY, 0);
    rig.root.rotation.set(0, 0, rootZ);

    // the hammer reaches the floor in front: a puff of dust, and a small shake for our own screen
    if (armed && (rig.prevSwing || 0) > 0.75 && p.swing <= 0.75) {
      fxDust(p.x + Math.sin(p.heading) * 58, p.y + Math.cos(p.heading) * 58, coarse ? 4 : 6);
      if (isMe) S.shake = Math.min(1.4, S.shake + 0.15);
    }
    rig.prevSwing = p.swing;

    rig.cup.visible = skill === 'milkTea' && (ph < 0 || ph < 0.42 || ph > 0.8); // gone while the thrown one flies
    rig.taser.visible = skill === 'electric';
    if (prop) {
      const item = skill === 'milkTea' ? rig.cup : rig.taser;
      _qa.copy(b.torso.quaternion).multiply(b.armR.quaternion).multiply(b.foreR.quaternion).multiply(b.handR.quaternion);
      item.quaternion.copy(_qa.invert()).multiply(prop); // stays "up" (cup) or "forward" (gun) in the body's frame
    }
    if (rig.cane) { // upright whatever the arm does, its tip a little out to the side
      _qa.copy(b.torso.quaternion).multiply(b.armL.quaternion).multiply(b.foreL.quaternion);
      rig.cane.quaternion.copy(_qa.invert()).multiply(_heldCane);
      rig.cane.visible = !p.dead;
    }

    // Knocked out: the knees go, the body falls back flat and the arms flop out; getting up runs the same way back.
    rig.lie += ((p.dead ? 1 : 0) - rig.lie) * Math.min(1, dt * (p.dead ? 9 : 6));
    if (rig.lie > 0.001) {
      const lie = rig.lie, up = 1 - lie, fold = Math.sin(Math.min(1, lie) * Math.PI);
      rig.root.rotation.set(-1.5 * lie, 0, rootZ * up);
      rig.root.position.set(rootX * up, rootY * up + 8.6 * lie, 18 * lie);
      b.torso.rotation.set(b.torso.rotation.x * up - 0.04 * lie + 0.3 * fold, b.torso.rotation.y * up, 0);
      b.head.rotation.set(0.08 * lie, 0.5 * lie, 0);
      const limb = (bone, x, z) => bone.rotation.set(mixTo(bone.rotation.x, x, lie), 0, mixTo(bone.rotation.z, z, lie));
      limb(b.legL, -0.06 - 0.5 * fold, 0.2); limb(b.legR, isVkl ? 0 : -0.5 - 0.5 * fold, -0.14);
      limb(b.shinL, 0.05 + 0.7 * fold, 0); limb(b.shinR, isVkl ? 0.05 : 0.9 + 0.4 * fold, 0);
      limb(b.footL, 0.3, 0); limb(b.footR, 0.2, 0);
      limb(b.armL, 0.1, 1.15); limb(b.armR, 0.1, -1.3); limb(b.foreL, -0.25, 0); limb(b.foreR, -0.7, 0); limb(b.handR, 0, 0);
      if (lie > 0.4) rig.hammer.visible = rig.cup.visible = rig.taser.visible = false;
    }
    rig.blob.material.opacity = quality === 'low' ? 0.62 : 0.34; // high mode has the real shadow too
    rig.blob.position.y = 3.4 - (p.fxLift || 0);
    rig.ring.position.y = 4 - (p.fxLift || 0);

    // The shot leaves the hand at the moment of the throw / jab (not from the middle of the body when the swing starts):
    // game.js leaves the target in p.fxShot, this fires it once the animation reaches the release point.
    if (p.fxShot && prop) {
      const milk = p.fxShot.skill === 'milkTea';
      if ((p.swing > 0 ? 1 - p.swing : 1) >= (milk ? 0.42 : 0.45)) {
        rig.g.updateMatrixWorld(true);
        _hand.set(0, milk ? 4 : 21, 0); // the cup's middle, or the gun's prongs
        (milk ? rig.cup : rig.taser).localToWorld(_hand);
        if (milk) fxMilkTea(_hand.x, _hand.z, p.fxShot.tx, p.fxShot.ty, _hand.y);
        else fxElectric(_hand.x, _hand.z, p.fxShot.tx, p.fxShot.ty, _hand.y);
        p.fxShot = null;
      }
    } else p.fxShot = null;

    const hf = p.dead ? 0 : p.hpFrac == null ? 1 : p.hpFrac;
    if (Math.abs(hf - rig.lastHp) > 0.004) {
      rig.lastHp = hf;
      rig.hpf.style.transform = 'scaleX(' + Math.max(0, Math.min(1, hf)).toFixed(3) + ')';
      rig.hpf.className = hf < 0.25 ? 'low' : hf < 0.55 ? 'mid' : '';
    }
    if (rig.hpt && p.hpLabel !== rig.lastHpLabel) {
      rig.lastHpLabel = p.hpLabel;
      rig.hpt.textContent = p.hpLabel || '';
    }
    rig.hpb.style.display = p.alwaysHp || (!p.dead && hf < 0.999) ? '' : 'none';
    rig.label.classList.toggle('down', !!p.dead);
    rig.label.classList.toggle('shielded', !p.dead && performance.now() < (p.shieldUntil || 0));

    rig.ring.visible = isMe;
    if (rig.lastName !== p.name) {
      rig.nm.textContent = p.name;
      rig.lastName = p.name;
    }
    if (rig.lastRole !== p.role || rig.lastCompany !== p.company) {
      rig.lastRole = p.role;
      rig.lastCompany = p.company;
      const r = ROLE_BY_ID[p.role];
      const parts = [];
      if (r) parts.push(r.emoji + ' ' + r.short);
      if (p.company) parts.push(p.company);
      rig.rl.textContent = parts.join(' · ');
    }
    const em = p.dead ? '💀' : p.emoteT > 0 && p.emote ? p.emote : '';
    if (em !== rig.lastEmote) {
      rig.emo.textContent = em;
      rig.lastEmote = em;
    }
    const ch = p.chatT > 0 && p.chat ? p.chat : '';
    if (ch !== rig.lastChat) {
      rig.bub.textContent = ch;
      rig.lastChat = ch;
    }
    rig.label.classList.toggle('me', isMe);
    rig.bar.style.display = isMe ? '' : 'none';
    if (isMe) {
      const f = Math.max(0, Math.min(1, S.manaFrac == null ? 1 : S.manaFrac));
      rig.fill.style.transform = 'scaleX(' + f.toFixed(3) + ')';
      rig.bar.classList.toggle('low', f < 0.2);
      rig.bar.classList.toggle('flash', S.manaEmptyT > 0);
    }
  }

  function disposePlayer(rig) {
    // A player owns their body, ground shadow, ring, pick box and electric effect. Materials of the body and the things
    // in hand are shared by everyone, and so are the held models (userData.shared).
    const geometries = new Set();
    const materials = new Set(rig.ownedMaterials);
    rig.g.traverse(o => { if (o.geometry && !o.geometry.userData.shared) geometries.add(o.geometry); });
    if (rig.electricFx) {
      for (const mesh of [rig.electricFx.outline, rig.electricFx.arcs]) materials.add(mesh.material);
    }
    scene.remove(rig.g);
    for (const geometry of geometries) geometry.dispose();
    for (const material of materials) material.dispose();
    rig.skeleton.dispose(); // its bone matrices live in a small texture
    rig.label.remove();
  }

  // ---- particles ----------------------------------------------------------
  const MAXD = 520;
  const debrisMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ flatShading: true, roughness: 0.9 }), MAXD);
  debrisMesh.frustumCulled = false;
  debrisMesh.castShadow = !coarse; // tiny airborne fragments do not need a second draw pass on phones
  debrisMesh.count = 0;
  debrisMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  const dZero = new THREE.Matrix4().makeScale(0, 0, 0);
  for (let i = 0; i < MAXD; i++) {
    debrisMesh.setMatrixAt(i, dZero);
    debrisMesh.setColorAt(i, new THREE.Color(0xffffff));
  }
  debrisMesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
  scene.add(debrisMesh);
  const D = Array.from({ length: MAXD }, () => ({ life: 0, max: 1, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, rx: 0, ry: 0, rz: 0, vr: 0, s: 1, color: new THREE.Color(0xffffff) }));
  let dNext = 0;

  const MAXS = 300;
  const sparkGeo = new THREE.BufferGeometry();
  const sparkPos = new Float32Array(MAXS * 3).fill(-9999);
  const sparkCol = new Float32Array(MAXS * 3);
  sparkGeo.setAttribute('position', new THREE.BufferAttribute(sparkPos, 3));
  sparkGeo.setAttribute('color', new THREE.BufferAttribute(sparkCol, 3));
  const glowTex = canvasTexture(64, 64, (ctx, w, h) => soft(ctx, w, h, [[0, 'rgba(255,255,255,1)'], [0.4, 'rgba(255,255,255,.55)'], [1, 'rgba(255,255,255,0)']]));
  const sparks = new THREE.Points(sparkGeo, new THREE.PointsMaterial({ size: 14, map: glowTex, vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
  sparks.frustumCulled = false;
  scene.add(sparks);
  const S_ = Array.from({ length: MAXS }, () => ({ life: 0, max: 1, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, c: [1, 1, 1] }));
  let sNext = 0;

  const puffTex = canvasTexture(64, 64, (ctx, w, h) => soft(ctx, w, h, [[0, 'rgba(255,255,255,.9)'], [0.6, 'rgba(255,255,255,.35)'], [1, 'rgba(255,255,255,0)']]));
  const MAXP = 56;
  const puffs = [];
  for (let i = 0; i < MAXP; i++) {
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: puffTex, color: 0x9aa0ab, transparent: true, depthWrite: false, opacity: 0 }));
    sp.visible = false;
    sp.userData = { life: 0, max: 1, vx: 0, vy: 0, vz: 0, s: 20 };
    scene.add(sp);
    puffs.push(sp);
  }
  let pNext = 0;

  const rand = (a, b) => a + Math.random() * (b - a);

  function fxDebris(x, y, z, n, colors) {
    for (let i = 0; i < n; i++) {
      const d = D[dNext];
      dNext = (dNext + 1) % MAXD;
      const a = Math.random() * Math.PI * 2;
      const sp = rand(90, 340);
      Object.assign(d, {
        paper: false, thin: false, life: rand(1.0, 1.9), max: 1.9, x: x + rand(-10, 10), y: y + rand(4, 24), z: z + rand(-10, 10),
        vx: Math.cos(a) * sp, vy: rand(180, 460), vz: Math.sin(a) * sp,
        rx: Math.random() * 6, ry: Math.random() * 6, rz: Math.random() * 6, vr: rand(-10, 10), s: rand(4, 11),
      });
      d.color.set(colors[Math.floor(Math.random() * colors.length)]);
    }
  }
  function fxSparks(x, y, z, n) {
    const cols = [[1, 0.83, 0.3], [1, 0.62, 0.18], [1, 0.95, 0.7]];
    for (let i = 0; i < n; i++) {
      const s = S_[sNext];
      sNext = (sNext + 1) % MAXS;
      const a = Math.random() * Math.PI * 2;
      const sp = rand(120, 380);
      Object.assign(s, {
        life: rand(0.3, 0.65), max: 0.65, x, y, z,
        vx: Math.cos(a) * sp, vy: rand(80, 320), vz: Math.sin(a) * sp, c: cols[i % 3],
      });
    }
  }
  // a ring of dust where the hammer lands
  function fxDust(x, z, n = 9) {
    for (let i = 0; i < n; i++) {
      const sp = puffs[pNext];
      pNext = (pNext + 1) % MAXP;
      const a = (i / n) * Math.PI * 2 + Math.random() * 0.5;
      const v = rand(50, 130);
      sp.visible = true;
      sp.position.set(x + Math.cos(a) * 8, 5, z + Math.sin(a) * 8);
      Object.assign(sp.userData, { life: rand(0.45, 0.8), max: 0.8, vx: Math.cos(a) * v, vy: rand(14, 42), vz: Math.sin(a) * v, s: rand(14, 24) });
    }
  }
  // What a broken thing throws up depends on what it was made of: splinters, glass or sheets of paper.
  const PAPERY = new Set(['printer', 'bookcase', 'trash', 'desk', 'conference']);
  const GLASSY = new Set(['laptop', 'monitor', 'tv', 'cooler', 'coffee', 'lamp']);
  const GLASS = ['#d8f1ff', '#9fd6ff', '#ffffff'], PAPER = ['#ffffff', '#fff6df', '#e8eef7'];
  const less = coarse ? 0.55 : 1; // fragments per event: a phone gets about half
  function fxBreak(o, colors) {
    const y = lift(o.type), big = PICK[o.type] ? Math.min(1.5, Math.max(0.7, PICK[o.type][1] / 70)) : 1;
    fxDebris(o.x, y, o.y, Math.round(22 * big * less), colors);
    if (GLASSY.has(o.type)) {
      for (let i = 0, n = Math.round(14 * less); i < n; i++) {
        const d = D[dNext];
        fxDebris(o.x, y + 20, o.y, 1, GLASS);
        d.s = rand(3, 7); d.thin = true; d.vy *= 1.15;
      }
    }
    if (PAPERY.has(o.type)) {
      for (let i = 0, n = Math.round(12 * less); i < n; i++) {
        const d = D[dNext];
        fxDebris(o.x, y + 40, o.y, 1, PAPER);
        Object.assign(d, { paper: true, s: rand(10, 16), vx: d.vx * 0.55, vz: d.vz * 0.55, vy: rand(150, 280), life: rand(1.6, 2.4) });
      }
    }
    fxImpact(o.x, y + 30, o.y, 82);
    spellRing(o.x, o.y, '#fff3cf', 78 * big, 0.32);
    fxDust(o.x, o.y, coarse ? 6 : 10);
  }
  // Comic impact star: snaps open where the blow landed and is gone in an eighth of a second.
  const starTex = canvasTexture(128, 128, (ctx, w, h) => {
    const star = (r0, r1, color) => {
      ctx.fillStyle = color; ctx.beginPath();
      for (let i = 0; i < 20; i++) {
        const r = i % 2 ? r1 : r0 * (i % 4 ? 0.78 : 1), a = i / 20 * Math.PI * 2;
        ctx.lineTo(w / 2 + Math.cos(a) * r, h / 2 + Math.sin(a) * r);
      }
      ctx.fill();
    };
    star(62, 30, '#ff8a2b'); star(52, 25, '#ffd34d'); star(36, 18, '#ffffff');
  });
  const stars = Array.from({ length: 6 }, () => {
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: starTex, transparent: true, depthTest: false, depthWrite: false }));
    sprite.visible = false; sprite.renderOrder = 5; scene.add(sprite);
    return { sprite, life: 0, size: 1 };
  });
  let starNext = 0;
  function fxImpact(x, y, z, size = 50) {
    const s = stars[starNext++ % stars.length];
    s.life = 0.13; s.size = size;
    s.sprite.position.set(x, y, z); s.sprite.material.rotation = rand(0, 6); s.sprite.scale.setScalar(size * 0.5); s.sprite.visible = true;
  }
  // Repaired: a mint ring and a few rising glints under the piece that drops in.
  let glintLoad = 0, glintAt = 0;
  function fxRepair(rig) {
    spellRing(rig.o.x, rig.o.y, '#7df3ba', Math.min(80, 26 + rig.wide * 0.5), 0.5);
    // "Gọi IT" replaces a whole office at once: fewer glints each when many arrive together
    glintLoad = Math.max(0, glintLoad - (time - glintAt) * 60); glintAt = time;
    const n = glintLoad > 40 ? 1 : coarse ? 4 : 7;
    glintLoad += n;
    for (let i = 0; i < n; i++) {
      const s = S_[sNext];
      sNext = (sNext + 1) % MAXS;
      const a = Math.random() * Math.PI * 2, r = rig.wide * 0.4;
      Object.assign(s, { life: 0.8, max: 0.8, x: rig.o.x + Math.cos(a) * r, y: rig.y + 8, z: rig.o.y + Math.sin(a) * r, vx: 0, vy: rand(300, 420), vz: 0, c: [0.45, 1, 0.75] });
    }
  }
  // A small arrow over the thing the next blow will reach (game.js puts it in S.aim).
  const aimTex = canvasTexture(64, 64, (ctx) => {
    ctx.lineJoin = 'round'; ctx.lineWidth = 9; ctx.strokeStyle = '#1b2230'; ctx.fillStyle = '#ffd34d';
    ctx.beginPath(); ctx.moveTo(12, 16); ctx.lineTo(52, 16); ctx.lineTo(32, 50); ctx.closePath(); ctx.stroke(); ctx.fill();
  });
  const aimMark = new THREE.Sprite(new THREE.SpriteMaterial({ map: aimTex, transparent: true, depthTest: false, depthWrite: false }));
  aimMark.visible = false; aimMark.renderOrder = 4; aimMark.scale.setScalar(20); scene.add(aimMark);
  function updateAim(S, me) {
    const a = S.aim;
    aimMark.visible = !!a && !!me && !me.dead && !a.broken;
    if (!aimMark.visible) return;
    const rig = a.type ? rigs.get(a.id) : null;
    const h = rig ? rig.y + rig.tall + 14 : a.boss ? 100 * BOSS_SCALE + 60 : a.snake ? 52 : a.mini ? 176 : 150;
    aimMark.position.set(a.x, h + (calm ? 0 : Math.sin(time * 6) * 3), a.y);
  }
  function fxProcess(x, z, radius) {
    for (let i = 0; i < 36; i++) {
      const index = dNext;
      fxDebris(x + rand(-radius * 0.65, radius * 0.65), rand(120, 220), z + rand(-radius * 0.65, radius * 0.65), 1, ['#ffffff', '#ddc9ff', '#a86dff']);
      const paper = D[index];
      paper.paper = true;
      paper.vy = rand(-100, -30);
      paper.vx *= 0.15;
      paper.vz *= 0.15;
      paper.life = paper.max = 1.4;
      paper.s = rand(12, 20);
    }
  }
  // Reused spell rings and ropes keep the mobile renderer bounded, without extra lights.
  const spellRings = Array.from({ length: 16 }, () => {
    const mesh = new THREE.Mesh(new THREE.RingGeometry(0.88, 1, 48), new THREE.MeshBasicMaterial({ color: 0x79ed9b, transparent: true, opacity: 0, side: THREE.DoubleSide, forceSinglePass: true, depthWrite: false }));
    mesh.rotation.x = -Math.PI / 2; mesh.visible = false; scene.add(mesh);
    return { mesh, life: 0 };
  });
  let ringNext = 0;
  function spellRing(x, z, color, radius, life, rise = 0) {
    const ring = spellRings[ringNext++ % spellRings.length];
    Object.assign(ring, { life, max: life, radius, rise });
    ring.mesh.material.color.set(color); ring.mesh.material.opacity = 0.85;
    ring.mesh.position.set(x, 4, z); ring.mesh.visible = true;
  }
  function fxSummon(x, z) {
    for (let i = 0; i < 3; i++) spellRing(x, z, i % 2 ? '#d1ff80' : '#53ec93', 70 + i * 32, 1.3 + i * 0.15, 100 + i * 45);
    fxDebris(x, 100, z, 22, ['#54dc87', '#caff83', '#25865b']);
    floatText(x, 260, z, 'TRIỆU HỒI RẮN', '#aaff9d', 22);
  }
  function fxDuelCast(x, z) {
    for (let i = 0; i < 3; i++) spellRing(x, z, '#ffc265', 90 + i * 55, 0.8 + i * 0.12, 25);
    floatText(x, 260, z, 'ĐẤU 1:1!', '#ffd38a', 24);
  }
  function fxBlow(x, z, tx, tz) {
    spellRing(x, z, '#d5f6ff', 65, 0.6, 60);
    // A short trail follows the direction of the gust.
    for (let i = 0; i < 8; i++) {
      const t = i / 8;
      fxSmoke(x + (tx - x) * t, 20 + t * 35, z + (tz - z) * t);
    }
  }
  const ropeGeometry = new THREE.CylinderGeometry(2.2, 2.2, 1, 6);
  const ropeMaterial = new THREE.MeshBasicMaterial({ color: 0xffc16a });
  const ropes = Array.from({ length: 4 }, () => {
    const group = new THREE.Group();
    for (let i = 0; i < 16; i++) group.add(new THREE.Mesh(ropeGeometry, ropeMaterial));
    group.visible = false; scene.add(group);
    return { group, life: 0 };
  });
  let ropeNext = 0;
  function fxRope(x, z, fromX, fromZ, tx, tz, duration) {
    const rope = ropes[ropeNext++ % ropes.length];
    Object.assign(rope, { life: duration, max: duration, x, z, fromX, fromZ, tx, tz });
    rope.group.visible = true;
  }
  const ropeStart = new THREE.Vector3(), ropeEnd = new THREE.Vector3(), ropeDirection = new THREE.Vector3();
  const ropeUp = new THREE.Vector3(0, 1, 0);
  // Door placement comes from the shared world, never unscaled map coordinates.
  const duelGate = new THREE.Group(); duelGate.name='duelGate';
  const gateGeo=new THREE.BoxGeometry(1,1,1);
  const gateRed=new THREE.MeshBasicMaterial({color:0xff493c});
  const gateAmber=new THREE.MeshBasicMaterial({color:0xffce63});
  const gateParts=[];
  for(const [y,z,height,width,material] of [
    [90,-.5,180,.065,gateAmber],[90,.5,180,.065,gateAmber],
    [38,0,14,1,gateRed],[90,0,14,1,gateRed],[142,0,14,1,gateRed],
    [90,-.25,130,.045,gateAmber],[90,.25,130,.045,gateAmber],
  ]) {
    const mesh=new THREE.Mesh(gateGeo,material);mesh.position.y=y;mesh.scale.set(14,height,1);
    gateParts.push({mesh,z,width});duelGate.add(mesh);
  }
  duelGate.visible=false;scene.add(duelGate);
  const duelFloor=new THREE.Mesh(new THREE.PlaneGeometry(1,1),new THREE.MeshBasicMaterial({color:0xff493c,transparent:true,opacity:.065,depthWrite:false,side:THREE.DoubleSide,forceSinglePass:true}));
  duelFloor.rotation.x=-Math.PI/2;duelFloor.visible=false;scene.add(duelFloor);
  const duelBorder=new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints([
    new THREE.Vector3(-.5,0,-.5),new THREE.Vector3(.5,0,-.5),new THREE.Vector3(.5,0,.5),new THREE.Vector3(-.5,0,.5),
  ]),new THREE.LineBasicMaterial({color:0xffba55,transparent:true,opacity:.9,depthWrite:false}));
  duelBorder.visible=false;scene.add(duelBorder);
  const duelGateLabel=document.createElement('div');duelGateLabel.className='duel-gate-label';
  duelGateLabel.hidden=true;duelGateLabel.setAttribute('aria-hidden','true');labelsEl.appendChild(duelGateLabel);
  const duelMark = new THREE.Mesh(new THREE.RingGeometry(27, 32, 40), new THREE.MeshBasicMaterial({ color: 0xffb02e, transparent: true, opacity: 0.8, side: THREE.DoubleSide, forceSinglePass: true, depthWrite: false }));
  duelMark.rotation.x = -Math.PI / 2; duelMark.visible = false; scene.add(duelMark);
  function updateSpells(dt, S) {
    for (const ring of spellRings) {
      if (ring.life <= 0) continue;
      ring.life = Math.max(0, ring.life - dt);
      const t = 1 - ring.life / ring.max;
      ring.mesh.visible = ring.life > 0;
      ring.mesh.scale.setScalar(ring.radius * (0.4 + t * 1.4));
      ring.mesh.position.y = 4 + t * ring.rise;
      ring.mesh.material.opacity = (1 - t) * 0.85;
    }
    for (const rope of ropes) {
      if (rope.life <= 0) continue;
      rope.life = Math.max(0, rope.life - dt); rope.group.visible = rope.life > 0;
      const t = 1 - rope.life / rope.max;
      const eased = t * t * (3 - 2 * t);
      const tx = rope.fromX + (rope.tx - rope.fromX) * eased, tz = rope.fromZ + (rope.tz - rope.fromZ) * eased;
      const extension = Math.min(1, t / 0.2);
      const ex = rope.x + (tx - rope.x) * extension, ez = rope.z + (tz - rope.z) * extension;
      for (let i = 0; i < rope.group.children.length; i++) {
        const a = i / 16, b = (i + 1) / 16;
        ropeStart.set(rope.x + (ex - rope.x) * a, 135 - 90 * a + Math.sin(a * Math.PI) * 35 * (1 - t), rope.z + (ez - rope.z) * a);
        ropeEnd.set(rope.x + (ex - rope.x) * b, 135 - 90 * b + Math.sin(b * Math.PI) * 35 * (1 - t), rope.z + (ez - rope.z) * b);
        const mesh = rope.group.children[i];
        mesh.position.copy(ropeStart).add(ropeEnd).multiplyScalar(0.5);
        ropeDirection.subVectors(ropeEnd, ropeStart);
        mesh.scale.y = ropeDirection.length();
        mesh.quaternion.setFromUnitVectors(ropeUp, ropeDirection.normalize());
      }
    }
    const active = S.duel?.target && performance.now() < S.duel.until && !S.boss?.dead;
    const door=S.world?.duelDoor, bounds=S.duel?.bounds;
    duelGate.visible=!!(active&&door);
    duelFloor.visible=duelBorder.visible=!!(active&&bounds);
    if (active&&bounds) {
      const width=bounds.x1-bounds.x0,depth=bounds.y1-bounds.y0;
      duelFloor.scale.set(width,depth,1);duelFloor.position.set((bounds.x0+bounds.x1)/2,4,(bounds.y0+bounds.y1)/2);
      duelBorder.scale.set(width,1,depth);duelBorder.position.set(duelFloor.position.x,5,duelFloor.position.z);
    }
    if(active&&door) {
      duelGate.position.set(door.x,0,door.y);duelGate.rotation.y=door.axis==='x'?Math.PI/2:0;
      for(const part of gateParts){part.mesh.position.z=part.z*door.width;part.mesh.scale.z=part.width*door.width;}
      const projected=project(door.x,215,door.y);
      duelGateLabel.hidden=!(projected.ok&&projected.sx>-120&&projected.sx<W+120&&projected.sy>0&&projected.sy<H);
      const text='🔒 PHÒNG KHÓA · '+Math.max(0,Math.ceil((S.duel.until-performance.now())/1000))+'s';
      if(duelGateLabel.textContent!==text)duelGateLabel.textContent=text;
      duelGateLabel.style.transform='translate('+projected.sx.toFixed(1)+'px,'+projected.sy.toFixed(1)+'px) translate(-50%,-100%)';
    } else duelGateLabel.hidden=true;
    duelMark.visible = !!active;
    if (active) {
      duelBorder.material.opacity = .8 + Math.sin(time * 3) * .1;
      const p = S.players.get(S.duel.target);
      duelMark.visible = !!p && !p.dead;
      if (p) duelMark.position.set(p.x, 5, p.y);
    }
  }

  function fxSmoke(x, y, z) {
    const sp = puffs[pNext];
    pNext = (pNext + 1) % MAXP;
    sp.visible = true;
    sp.position.set(x + rand(-10, 10), y, z + rand(-10, 10));
    Object.assign(sp.userData, { life: rand(1.1, 1.8), max: 1.8, vx: rand(-12, 12), vy: rand(34, 60), vz: rand(-12, 12), s: rand(16, 26) });
  }

  const eul = new THREE.Euler();
  const quat = new THREE.Quaternion();
  const mtx = new THREE.Matrix4();
  const pos = new THREE.Vector3();
  const scl = new THREE.Vector3();
  // Reuse a bounded pool of code-built cups, even while everyone holds Space.
  const teaGeo = merge([
    cyl(9, 6, 23, 0xc58d62), cyl(10, 10, 3, 0xffe6d0, 0, 13),
    cyl(1.5, 1.5, 20, 0xf57ca2, 3, 24),
    ...[-4, 0, 4].map(x => sph(2, 0x352321, x, -6, 5)),
  ]);
  const teaCups = Array.from({ length: 32 }, () => {
    const mesh = new THREE.Mesh(teaGeo, bodyMat);
    mesh.visible = false;
    scene.add(mesh);
    return { mesh, life: 0, x: 0, z: 0, tx: 0, tz: 0 };
  });
  let teaNext = 0;
  function fxMilkTea(x, z, tx, tz, y = 65) {
    const cup = teaCups[teaNext];
    teaNext = (teaNext + 1) % teaCups.length;
    Object.assign(cup, { life: 0.3, x, z, tx, tz, y0: y });
    cup.mesh.position.set(x, y, z);
    cup.mesh.rotation.set(0, 0, 0);
    cup.mesh.visible = true;
  }

  // Short-lived branching arcs: bounded buffers and no extra lights or post-processing.
  const electricArcs = Array.from({ length: 24 }, () => {
    const positions = new Float32Array(3 * 8 * 2 * 3);
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const material = new THREE.LineBasicMaterial({ color: 0x9bf5ff, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
    const mesh = new THREE.LineSegments(geometry, material);
    mesh.visible = false;
    mesh.frustumCulled = false;
    scene.add(mesh);
    return { mesh, positions, life: 0, x: 0, z: 0, tx: 0, tz: 0 };
  });
  let electricNext = 0;
  function fxElectric(x, z, tx, tz, y = 65) {
    const arc = electricArcs[electricNext];
    electricNext = (electricNext + 1) % electricArcs.length;
    Object.assign(arc, { life: 0.25, x, z, tx, tz, y0: y });
    // Fill its reused buffer on the next update before making it visible.
    arc.mesh.visible = false;
    fxSparks(tx, 45, tz, 5);
  }

  function updateParticles(dt) {
    for (const arc of electricArcs) {
      if (arc.life <= 0) continue;
      arc.life = Math.max(0, arc.life - dt);
      arc.mesh.visible = arc.life > 0;
      if (!arc.life) continue;
      let offset = 0;
      for (let branch = 0; branch < 3; branch++) {
        let px = arc.x, py = arc.y0, pz = arc.z;
        for (let segment = 1; segment <= 8; segment++) {
          const t = segment / 8;
          const jitter = segment === 8 ? 0 : 12;
          const x = arc.x + (arc.tx - arc.x) * t + rand(-jitter, jitter);
          const y = arc.y0 + (45 - arc.y0) * t + rand(-jitter, jitter);
          const z = arc.z + (arc.tz - arc.z) * t + rand(-jitter, jitter);
          arc.positions.set([px, py, pz, x, y, z], offset);
          offset += 6;
          px = x; py = y; pz = z;
        }
      }
      arc.mesh.geometry.attributes.position.needsUpdate = true;
      arc.mesh.material.opacity = Math.min(1, arc.life / 0.1);
    }

    for (const cup of teaCups) {
      if (cup.life <= 0) continue;
      cup.life = Math.max(0, cup.life - dt);
      const t = 1 - cup.life / 0.3;
      cup.mesh.position.set(cup.x + (cup.tx - cup.x) * t, cup.y0 + (35 - cup.y0) * t + Math.sin(t * Math.PI) * 45, cup.z + (cup.tz - cup.z) * t);
      cup.mesh.rotation.z = t * Math.PI * 2;
      if (cup.life === 0) {
        cup.mesh.visible = false;
        fxDebris(cup.tx, 35, cup.tz, 12, ['#c58d62', '#ffe6d0', '#352321']);
      }
    }

    let liveDebris = 0;
    for (let i = 0; i < MAXD; i++) {
      const d = D[i];
      if (d.life <= 0) continue;
      d.life -= dt;
      if (d.life <= 0) continue;
      d.vy -= (d.paper ? 180 : 950) * dt;
      d.x += d.vx * dt;
      d.y += d.vy * dt;
      d.z += d.vz * dt;
      if (d.y < d.s / 2) {
        d.y = d.s / 2;
        d.vy *= -0.35;
        d.vx *= 0.7;
        d.vz *= 0.7;
        d.vr *= 0.6;
      }
      d.rx += d.vr * dt;
      d.rz += d.vr * 0.6 * dt;
      const k = Math.min(1, d.life / 0.5) * d.s;
      eul.set(d.rx, d.ry, d.rz);
      quat.setFromEuler(eul);
      pos.set(d.x, d.y, d.z);
      scl.set(k, k * (d.paper ? 0.06 : d.thin ? 0.14 : 0.7), d.paper ? k * 0.72 : k);
      mtx.compose(pos, quat, scl);
      debrisMesh.setMatrixAt(liveDebris, mtx);
      debrisMesh.setColorAt(liveDebris, d.color);
      liveDebris++;
    }
    debrisMesh.count = liveDebris;
    debrisMesh.visible = liveDebris > 0;
    if (liveDebris) {
      debrisMesh.instanceMatrix.clearUpdateRanges();
      debrisMesh.instanceMatrix.addUpdateRange(0, liveDebris * 16);
      debrisMesh.instanceColor.clearUpdateRanges();
      debrisMesh.instanceColor.addUpdateRange(0, liveDebris * 3);
      debrisMesh.instanceMatrix.needsUpdate = true;
      debrisMesh.instanceColor.needsUpdate = true;
    }

    let sd = false;
    for (let i = 0; i < MAXS; i++) {
      const s = S_[i];
      if (s.life <= 0) continue;
      s.life -= dt;
      if (s.life <= 0) {
        sparkPos[i * 3 + 1] = -9999;
        sd = true;
        continue;
      }
      s.vy -= 600 * dt;
      s.x += s.vx * dt;
      s.y = Math.max(1, s.y + s.vy * dt);
      s.z += s.vz * dt;
      const f = s.life / s.max;
      sparkPos[i * 3] = s.x;
      sparkPos[i * 3 + 1] = s.y;
      sparkPos[i * 3 + 2] = s.z;
      sparkCol[i * 3] = s.c[0] * f;
      sparkCol[i * 3 + 1] = s.c[1] * f;
      sparkCol[i * 3 + 2] = s.c[2] * f;
      sd = true;
    }
    if (sd) {
      sparkGeo.attributes.position.needsUpdate = true;
      sparkGeo.attributes.color.needsUpdate = true;
    }

    for (const s of stars) {
      if (s.life <= 0) continue;
      s.life -= dt;
      s.sprite.visible = s.life > 0;
      const t = 1 - Math.max(0, s.life) / 0.13;
      s.sprite.scale.setScalar(s.size * (t < 0.4 ? 0.5 + t * 1.5 : 1.1 - (t - 0.4) * 0.9));
    }

    for (const sp of puffs) {
      const u = sp.userData;
      if (!sp.visible) continue;
      u.life -= dt;
      if (u.life <= 0) {
        sp.visible = false;
        continue;
      }
      sp.position.x += u.vx * dt;
      sp.position.y += u.vy * dt;
      sp.position.z += u.vz * dt;
      const f = u.life / u.max;
      sp.material.opacity = f * 0.5;
      const s = u.s * (1.6 - f * 0.6);
      sp.scale.set(s, s, 1);
    }
  }

  // ---- floating texts (DOM, pinned to a 3D point) --------------------------
  const texts = [];
  const maxTexts = coarse ? 16 : 40;
  function floatText(x, y, z, text, color, size) {
    // messages about the same thing stack instead of covering each other
    for (const t of texts) if (t.life > 0.95 && Math.abs(t.x - x) < 70 && Math.abs(t.z - z) < 60 && Math.abs(t.y - y) < 20) y = t.y + 22;
    const el = document.createElement('div');
    el.className = 'ftext';
    el.textContent = text;
    el.style.color = color;
    el.style.fontSize = (coarse ? Math.max(13, size * 0.9) : size) + 'px';
    el.style.display = 'none'; // shown by the next drawn frame, which places it; a phone skips some frames
    labelsEl.appendChild(el);
    texts.push({ el, x, y, z, life: 1.1, max: 1.1 });
    while (texts.length > maxTexts) texts.shift().el.remove();
  }

  // Hidden effects otherwise compile their programs on the first hammer impact.
  // compileAsync uses parallel shader compilation where the driver supports it.
  const effectPrograms = new THREE.Group();
  const warmPuff = puffs[0].clone();
  warmPuff.visible = true;
  warmPuff.frustumCulled = false;
  warmPuff.material = puffs[0].material.clone(); // opacity stays zero, so the warmup never paints a puff
  effectPrograms.add(debrisMesh.clone(), sparks.clone(), warmPuff);
  // The see-through copy of a tall thing in front of us belongs to no object until then: show it on a triangle without area.
  const nothing = new THREE.BufferGeometry();
  for (const [name, size] of [['position', 3], ['normal', 3], ['uv', 2], ['color', 4]]) nothing.setAttribute(name, new THREE.BufferAttribute(new Float32Array(3 * size), size));
  for (const material of [veilBody, veilGlow]) {
    const mesh = new THREE.Mesh(nothing, material);
    mesh.frustumCulled = false;
    effectPrograms.add(mesh);
  }
  effectPrograms.visible = false;
  let warmedQuality = null;
  function warmEffects() {
    if (!batchesBuilt || warmedQuality === quality) return;
    warmedQuality = quality;
    // The whole scene too, seen or not: the other rooms' floors, glass, floor marks and rings. Each one compiled when it
    // first came into view froze the picture for 50 to 170 ms, in the middle of a walk or on the first break.
    Promise.all([renderer.compileAsync(effectPrograms, camera, scene), renderer.compileAsync(scene, camera)]).then(() => {
      // A transparent first draw also initializes uniforms/textures; compile alone leaves
      // driver queries deferred until the first real hit on some WebGL implementations.
      effectPrograms.visible = true;
      scene.add(effectPrograms);
    }).catch(() => {
      warmedQuality = null; // rendering still works; a later quality change can retry
    });
  }

  // ---- projection ---------------------------------------------------------
  const v3 = new THREE.Vector3();
  const _proj = { sx: 0, sy: 0, ok: false };
  let W = 1;
  let H = 1;
  function project(x, y, z) {
    v3.set(x, y, z).project(camera);
    _proj.sx = (v3.x * 0.5 + 0.5) * W;
    _proj.sy = (-v3.y * 0.5 + 0.5) * H;
    _proj.ok = v3.z < 1 && v3.z > -1;
    return _proj;
  }

  // ---- health bars over damaged objects -------------------------------------
  // Green while healthy, orange once half gone, red on the last hit. Undamaged and broken objects show none.
  const BAR_LIFT = { laptop: 48, monitor: 74, chair: 80, printer: 76, cooler: 122, coffee: 92, server: 168, plant: 88, desk: 78, tv: 112, toilet: 72, sink: 72, safe: 74, bookcase: 200, lamp: 200, trash: 70, coatrack: 150, fridge: 86, speaker: 110, sofa: 80, table: 80, conference: 80 };
  const hpBars = new Map(); // object id -> { el, fill, tone, ratio }
  function hpTone(hp, max) {
    const r = hp / max;
    if (hp <= 1 || r <= 0.34) return 'hot';
    return r <= 0.6 ? 'warm' : 'cool';
  }
  function updateHealthBars(S) {
    for (const o of S.objects) {
      const damaged = !o.broken && o.hp > 0 && o.hp < o.hpMax;
      let b = hpBars.get(o.id);
      if (!damaged) {
        if (b && !b.hidden) {
          b.el.style.display = 'none';
          b.hidden = true;
        }
        continue;
      }
      const rg = rigs.get(o.id);
      const dropped = rg ? lift(o.type) - rg.group.position.y : 0; // a screen that fell with its desk
      const pr = project(o.x, (rg?.barLift || BAR_LIFT[o.type] || 70) - dropped, o.y);
      const on = pr.ok && pr.sx > -60 && pr.sx < W + 60 && pr.sy > -30 && pr.sy < H + 30;
      if (!b) {
        const el = document.createElement('div');
        el.className = 'hpbar';
        el.setAttribute('aria-hidden', 'true');
        el.style.display = 'none'; // shown below once it is on screen and positioned
        const fill = document.createElement('i');
        el.appendChild(fill);
        labelsEl.appendChild(el);
        b = { el, fill, tone: '', ratio: -1, hidden: true };
        hpBars.set(o.id, b);
      }
      if (!on) {
        if (!b.hidden) {
          b.el.style.display = 'none';
          b.hidden = true;
        }
        continue;
      }
      if (b.hidden) {
        b.el.style.display = '';
        b.hidden = false;
      }
      const ratio = o.hp / o.hpMax;
      if (ratio !== b.ratio) {
        b.ratio = ratio;
        b.fill.style.transform = 'scaleX(' + ratio.toFixed(3) + ')';
      }
      const tone = hpTone(o.hp, o.hpMax);
      if (tone !== b.tone) {
        b.tone = tone;
        b.el.className = 'hpbar ' + tone;
      }
      b.el.style.transform = 'translate(' + pr.sx.toFixed(1) + 'px,' + pr.sy.toFixed(1) + 'px) translate(-50%,-100%)';
    }
  }

  // ---- per-frame ----------------------------------------------------------
  let time = 0, frameNo = 0;
  // Shadow box fitted to the view (see update). Scratch objects are reused: this runs every frame.
  const SHADOW_MARGIN = 220; // the tallest walls (280) throw shadows about 170 long; a little extra for safety
  const fitRay = new THREE.Raycaster();
  const fitNdc = new THREE.Vector2();
  const fitHit = new THREE.Vector3();
  const fitGround = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  const fitView = new THREE.Matrix4();
  const fitPts = [];
  for (let i = 0; i < 8; i++) fitPts.push(new THREE.Vector3());
  let fitKey = '';
  function fitShadowBox(d = 600) {
    camera.updateMatrixWorld();
    let n = 0;
    const maxShadowDist = Math.min(2400, Math.max(1200, d * 2.2));
    for (const [x, y] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      fitNdc.set(x, y);
      fitRay.setFromCamera(fitNdc, camera);
      // clamp ground ray to practical visible radius so distant horizon does not bloat shadow map
      if (!fitRay.ray.intersectPlane(fitGround, fitHit) || fitHit.distanceTo(camera.position) > maxShadowDist) fitRay.ray.at(maxShadowDist, fitHit);
      fitPts[n++].set(fitHit.x, 0, fitHit.z);
      fitPts[n++].set(fitHit.x, 160, fitHit.z); // the tops of furniture standing at the edge of the view
    }
    // light space: the shadow camera sits at the sun and looks at its target
    fitView.lookAt(sun.position, sun.target.position, THREE.Object3D.DEFAULT_UP);
    fitView.setPosition(sun.position);
    fitView.invert();
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (const p of fitPts) {
      p.applyMatrix4(fitView);
      x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x);
      y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y);
      z0 = Math.min(z0, p.z); z1 = Math.max(z1, p.z);
    }
    // snap to 40 units so the box does not change size (and the shadows shimmer) on every small camera move
    const q = (v, up) => (up ? Math.ceil(v / 40) : Math.floor(v / 40)) * 40;
    const l = q(x0 - SHADOW_MARGIN, false), r = q(x1 + SHADOW_MARGIN, true), b = q(y0 - SHADOW_MARGIN, false), t = q(y1 + SHADOW_MARGIN, true);
    const near = Math.max(10, -z1 - 400), far = -z0 + 400;
    const key = l + ',' + r + ',' + b + ',' + t + ',' + Math.round(near / 40) + ',' + Math.round(far / 40);
    if (key === fitKey) return;
    fitKey = key;
    const sc2 = sun.shadow.camera;
    sc2.left = l; sc2.right = r; sc2.bottom = b; sc2.top = t;
    sc2.near = near; sc2.far = far;
    sc2.updateProjectionMatrix();
    shadowR = Math.min(1300, Math.max(r - l, t - b) / 2);
  }
  function update(dt, S) {
    if (!loaded || !pendingBuild) return; // models still loading
    if (!built) buildNow(...pendingBuild, S.objects, S.types);
    time += dt;
    const me = S.players.get(S.me);
    localPlayerId = S.me;

    for (const door of stallDoors) {
      let nearby = false;
      for (const p of S.players.values()) if (!p.dead && Math.hypot(p.x - door.x, p.y - door.y) < 160) { nearby = true; break; }
      const angle = nearby ? Math.PI / 2 : 0;
      door.hinge.rotation.y += (angle - door.hinge.rotation.y) * Math.min(1, dt * 10);
    }

    // camera follows the player
    if (me) {
      if (!cam.ready) {
        cam.x = me.x;
        cam.z = me.y;
        cam.ready = true;
      }
      const k = 1 - Math.exp(-dt * 7);
      cam.x += (me.x - cam.x) * k;
      cam.z += (me.y - cam.z) * k;
    }
    const aspect = W / H;
    const wide = aspect < 1.25 ? 1 + (1.25 - aspect) * 0.9 : 1;
    const d = Math.min(cam.dist * wide, zoomMax * 1.45);
    // the fog follows the camera: with fixed distances the far half of the screen went dark whenever we zoomed out,
    // and a phone (which pulls the camera back further) was always dark
    scene.fog.near = d * 1.8;
    scene.fog.far = d * 4.5;
    const sh = calm ? 0 : S.shake;
    // Continuous, lighter impact feedback on phones; random jumps at every display frame
    // looked like dropped frames even when the renderer kept up (especially at 120 Hz).
    const jx = sh > 0 ? (coarse ? Math.sin(time * 44) * sh * 2.5 : (Math.random() - 0.5) * sh * 14) : 0;
    const jy = sh > 0 ? (coarse ? Math.sin(time * 51) * sh * 1.5 : (Math.random() - 0.5) * sh * 10) : 0;
    const zoomProgress = Math.max(0, Math.min(1, (d - zoomStart) / Math.max(1, zoomMax - zoomStart)));
    const currentPitch = cam.pitch + zoomProgress * 0.24; // dynamically elevates from 0.58 up to 0.82 rad when zooming out for whole-room panorama
    camera.position.set(cam.x + jx, Math.sin(currentPitch) * d + 40 + jy, cam.z + Math.cos(currentPitch) * d);
    camera.lookAt(cam.x, 38, cam.z);

    // The sun's shadow box is fitted to the ground the camera actually sees (plus a margin for shadows cast into the
    // view from just outside it), in the light's own space. It used to be a square sized from the camera distance:
    // 5400 wide when zoomed out, so the shadow pass drew almost the whole office (726 draws, 2.2M triangles on an
    // iPad view, against 327 for the picture itself) and cost about 6 ms a frame in Safari on iPad and iPhone.
    const sunDist = 1280 + shadowR * 0.9; // further away for a bigger box, so no ground point ends up behind the light
    sun.position.set(cam.x - (500 / 1280) * sunDist, (1100 / 1280) * sunDist, cam.z + (450 / 1280) * sunDist);
    sun.target.position.set(cam.x, 0, cam.z);
    if (sun.castShadow) fitShadowBox(d);
    // On touch screens the shadow map is redrawn every other frame. Its light matrix is stored with it, so a moving
    // camera does not make the shadows slide.
    renderer.shadowMap.autoUpdate = !coarse;
    if (coarse) renderer.shadowMap.needsUpdate = (frameNo = (frameNo + 1) % 2) === 0;

    // objects
    for (const o of S.objects) updateObject(o, dt, S, me);
    if (!batchesBuilt && rigs.size && rigs.size === S.objects.length) { buildBatches(); warmEffects(); }
    updateChunks(dt);

    // players
    for (const [id, p] of S.players) {
      let rig = players.get(id);
      if (!rig) {
        rig = makePlayer(p);
        players.set(id, rig);
      }
      rig.g.userData.down = p.dead;
      updatePlayer(rig, p, dt, id === S.me, S);
      updateElectricTarget(rig, rig.root, shockGeometry(), p.electricUntil);
    }
    for (const [id, rig] of players) {
      if (!S.players.has(id)) {
        disposePlayer(rig);
        players.delete(id);
      }
    }
    updateBoss(dt, S);
    updateSnakes(dt, S);
    updateMinis(dt, S);

    updateSpells(dt, S);
    updateParticles(dt);
    updateAim(S, me);
    renderer.render(scene, camera);
    if (effectPrograms.visible) {
      scene.remove(effectPrograms);
      effectPrograms.visible = false;
    }

    // DOM overlays (after render so the camera matrices are current)
    updateHealthBars(S);
    if (bossRig) {
      const bp = S.boss && S.boss.pl;
      const pr = bp ? project(bp.x, 100 * BOSS_SCALE + 8, bp.y) : null;
      const on = !!pr && !S.boss.dead && pr.ok && pr.sx > -120 && pr.sx < W + 120 && pr.sy > -60 && pr.sy < H + 60;
      bossRig.label.style.display = on ? '' : 'none';
      if (on) bossRig.label.style.transform = 'translate(' + pr.sx.toFixed(1) + 'px,' + pr.sy.toFixed(1) + 'px) translate(-50%,-100%)';
    }
    for (const [id, rig] of miniRigs) {
      const b = id === 'PROFK' ? S.profk : S.minis.get(id), pr = b ? project(b.x, id === 'PROFK' ? 134 : 126, b.y) : null;
      const on = !!pr && b.hp > 0 && pr.ok && pr.sx > -120 && pr.sx < W + 120 && pr.sy > -60 && pr.sy < H + 60;
      rig.label.style.display = on ? '' : 'none';
      if (on) rig.label.style.transform = 'translate(' + pr.sx.toFixed(1) + 'px,' + pr.sy.toFixed(1) + 'px) translate(-50%,-100%)';
    }
    for (const [id, rig] of players) {
      const p = S.players.get(id);
      if (!p) continue;
      const pr = project(p.x, 110, p.y);
      const on = pr.ok && pr.sx > -80 && pr.sx < W + 80 && pr.sy > -40 && pr.sy < H + 40;
      rig.label.style.display = on ? '' : 'none';
      if (on) rig.label.style.transform = 'translate(' + pr.sx.toFixed(1) + 'px,' + pr.sy.toFixed(1) + 'px) translate(-50%,-100%)';
    }
    for (let i = texts.length - 1; i >= 0; i--) {
      const t = texts[i];
      t.life -= dt;
      if (t.life <= 0) {
        t.el.remove();
        texts.splice(i, 1);
        continue;
      }
      t.y += 70 * dt;
      const pr = project(t.x, t.y, t.z);
      t.el.style.display = pr.ok ? '' : 'none';
      t.el.style.opacity = String(Math.min(1, t.life * 2));
      t.el.style.translate = 'calc(' + pr.sx.toFixed(1) + 'px - 50%) calc(' + pr.sy.toFixed(1) + 'px - 50%)';
    }
  }

  // ---- picking ------------------------------------------------------------
  const ray = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  const ground = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  const hitPt = new THREE.Vector3();
  function pick(clientX, clientY) {
    const bounds = canvas.getBoundingClientRect();
    ndc.set(((clientX - bounds.left) / bounds.width) * 2 - 1, -((clientY - bounds.top) / bounds.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    const live = proxies.filter((p) => !p.userData.broken);
    for (const rig of snakeRigs.values()) { rig.proxy.updateWorldMatrix(true, false); live.push(rig.proxy); }
    for (const [id, rig] of players) {
      if (id === localPlayerId || rig.g.userData.down) continue;
      if (!rig.pickProxy) {
        rig.pickProxy = new THREE.Mesh(new THREE.BoxGeometry(44, 105, 44), pickMat);
        rig.pickProxy.position.y = 52;
        rig.pickProxy.userData.playerId = id;
        rig.g.add(rig.pickProxy);
      }
      rig.pickProxy.updateWorldMatrix(true, false);
      live.push(rig.pickProxy);
    }
    const hits = ray.intersectObjects(live, false);
    if (hits.length) {
      const data = hits[0].object.userData;
      if (data.snakeId !== undefined) return { snakeId: data.snakeId };
      return data.playerId !== undefined ? { playerId: data.playerId } : { objectId: data.objId };
    }
    if (ray.ray.intersectPlane(ground, hitPt)) return { x: hitPt.x, y: hitPt.z };
    return null;
  }

  // ---- graphics quality. High (the default on computers): supersampled, sharp shadows, soft studio light. Low (the safe option, default on touch screens): fewer pixels, baked floor light and blob shadows. Both
  // render straight to the screen: there is no post-processing chain. ----
  // Safe mode on a phone draws up to 1.5 pixels per CSS pixel; 1 looked blocky on a 3x screen. If the phone cannot
  // keep up, `ease` steps it down (never up again in this visit, so the picture does not pump).
  let easeSteps = 0;
  function ratioFor(dpr) {
    if (quality === 'high') return Math.max(1, Math.min(2, Math.max(dpr, 1.5)) - easeSteps * 0.25);
    return Math.max(Math.min(dpr, 1), Math.min(dpr, coarse ? 1.5 : 1) - easeSteps * 0.25);
  }
  function ease() {
    const before = renderer.getPixelRatio();
    easeSteps++;
    const next = ratioFor(window.devicePixelRatio || 1);
    if (next >= before) { easeSteps--; return false; }
    renderer.setPixelRatio(next);
    return true;
  }
  function setQuality(q) {
    quality = q === 'low' ? 'low' : 'high';
    const dpr = window.devicePixelRatio || 1;
    renderer.setPixelRatio(ratioFor(dpr));
    const shadows = quality === 'high';
    const size = coarse ? 1024 : 2048;
    renderer.shadowMap.enabled = shadows;
    sun.castShadow = shadows;
    if (!shadows || sun.shadow.mapSize.x !== size) {
      if (sun.shadow.map) {
        sun.shadow.map.dispose();
        sun.shadow.map = null;
      }
      if (sun.shadow.mapPass) {
        sun.shadow.mapPass.dispose();
        sun.shadow.mapPass = null;
      }
    }
    sun.shadow.mapSize.set(size, size);
    if (shadows) renderer.shadowMap.needsUpdate = true;
    scene.environment = quality === 'high' ? envTex : null;
    hemi.intensity = quality === 'high' ? 1.5 : 1.95; // makes up for the studio light that only high mode has
    if (floorUniforms) floorUniforms.bakeSun.value = quality === 'low' ? 0.42 : 0;
    warmEffects();
    if (W) resize(W, H);
  }

  function resize(w, h) {
    W = w;
    H = h;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    ({ min: zoomMin, max: zoomMax, start: zoomStart } = zoomRange(h));
    cam.dist = zoomChosen ? Math.min(zoomMax, Math.max(zoomMin, cam.dist)) : zoomStart;
  }

  // for the zoom buttons: are we at the closest or the furthest view?
  function zoomLimits() {
    return { atMin: cam.dist <= zoomMin + 1, atMax: cam.dist >= zoomMax - 1, min: zoomMin, max: zoomMax, start: zoomStart, dist: cam.dist };
  }

  function zoom(delta) {
    cam.dist = Math.min(zoomMax, Math.max(zoomMin, cam.dist * (1 + delta)));
    zoomChosen = true;
    try {
      localStorage.setItem('br-zoom-v4', String(Math.round(cam.dist)));
    } catch (e) { /* ignore */ }
  }

  function resetZoom() {
    cam.dist = zoomStart;
    zoomChosen = false;
    try {
      localStorage.removeItem('br-zoom-v4');
    } catch (e) { /* ignore */ }
  }

  // One button press: snap to the next of the evenly spaced levels between the closest and furthest view.
  function zoomStep(dir) {
    const ratio = Math.log(zoomMax / zoomMin) / ZOOM_STEPS;
    const level = Math.log(cam.dist / zoomMin) / ratio;
    const next = Math.min(ZOOM_STEPS, Math.max(0, dir > 0 ? Math.floor(level + 0.01) + 1 : Math.ceil(level - 0.01) - 1));
    zoom(zoomMin * Math.exp(next * ratio) / cam.dist - 1);
  }

  // Is anything on the move that a lower frame rate would spoil? (the characters' idle breathing is not)
  function busy(S) {
    const me = S.players.get(S.me);
    if (S.shake > 0 || (me && Math.hypot(me.x - cam.x, me.y - cam.z) > 1.5)) return true;
    if (debrisMesh.count || texts.length || aimMark.visible && S.smashHeld) return true;
    if (chunkPool.some(k => k.life > 0) || puffs.some(p => p.visible) || spellRings.some(r => r.life > 0)) return true;
    const reach = cam.dist * 1.8, near = (o) => Math.abs(o.x - cam.x) < reach && Math.abs(o.y - cam.z) < reach;
    for (const p of S.players.values()) if ((p.moving || p.swing > 0 || p.forcedMotion) && near(p)) return true;
    for (const s of S.snakes.values()) if (near(s)) return true;
    for (const b of S.minis.values()) if (b.hp > 0 && (b.pl.moving || b.wind || b.pl.swing > 0) && near(b)) return true;
    const b = S.boss;
    if (b && !b.dead && (b.wind || b.cast || b.pl.moving || b.pl.swing > 0) && near(b)) return true;
    return !!(S.profk && near(S.profk));
  }

  function cameraTo(x, y) {
    cam.x = x;
    cam.z = y;
    cam.ready = true;
  }

  return {
    renderer, build, update, pick, resize, setQuality, getQuality: () => quality, zoom, zoomStep, resetZoom, zoomLimits, cameraTo, ready, busy, ease,
    fx: { hit: fxHit, smash: fxBreak, impact: fxImpact, summon: fxSummon, duelCast: fxDuelCast, blow: fxBlow, rope: fxRope, process: fxProcess, electric: fxElectric, milkTea: fxMilkTea, debris: fxDebris, sparks: fxSparks, smoke: fxSmoke, dust: fxDust, floatText },
    objectHeight: (type) => (PICK[type] ? PICK[type][1] : 40) + lift(type),
    lift: (type) => lift(type),
  };
}
