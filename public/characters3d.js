// People: players, VKL and the others from upstairs. A whole body is one skinned mesh (one draw) sculpted in code in
// its rest pose: standing, arms hanging, facing +z, about 84 units tall. Sleeves and trousers are lofted tubes whose
// joints blend between two bones, so elbows and knees bend without gaps. scene3d.js animates the bones.

import * as THREE from 'three';
import { mergeGeometries } from './vendor/BufferGeometryUtils.js';
import { box, sbox, cyl, sph, ell, pill, turned, pillow, paint, place, shade, mix, merge, smoothNormals, MATTE, SATIN, GLOSS } from './geometry3d.js';

const B = { hips: 0, torso: 1, head: 2, armL: 3, foreL: 4, armR: 5, foreR: 6, handR: 7, legL: 8, shinL: 9, footL: 10, legR: 11, shinR: 12, footR: 13, hair: 14 };
const SKIN = ['#f3c9a2', '#e2ab7f', '#c68a5f', '#93603f', '#f8dabc'];
const HAIR = ['#26222a', '#4a3223', '#7a5230', '#c99a35', '#8a3a30', '#33303f'];
const PANTS = ['#2f3a52', '#5a4a3d', '#3a3f48', '#41608c', '#6b6455'];
const hash = (n, salt) => { let h = Math.imul((n | 0) + salt * 7919, 0x45d9f3b); h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d); return (h ^ (h >>> 12)) >>> 0; };

// ---------------------------------------------------------------- sculpting ----
function bindTo(g, fn) {
  const n = g.attributes.position.count, p = g.attributes.position;
  const si = new Uint16Array(n * 4), sw = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) {
    const [a, b = 0, w = 0] = fn(p.getX(i), p.getY(i), p.getZ(i), i);
    si[i * 4] = a; si[i * 4 + 1] = b; sw[i * 4] = 1 - w; sw[i * 4 + 1] = w;
  }
  g.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4));
  g.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4));
  return g;
}
function rod(a, b, r, hex) {
  const A = new THREE.Vector3(...a), d = new THREE.Vector3(...b).sub(A), g = paint(new THREE.CylinderGeometry(r, r, d.length(), 6), hex, GLOSS);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.clone().normalize()));
  return g.translate(A.x + d.x / 2, A.y + d.y / 2, A.z + d.z / 2);
}
const rigid = (bone, list) => list.map((g) => bindTo(g, () => [bone]));
const _col = new THREE.Color();
// A closed tube through rings [y, halfWidth, halfDepth, colour, bone, otherBone, itsWeight, x, z, squareness]. A ring
// repeated with another colour gives a crisp hem.
function loft(rings, seg = 12, gl = 0.18) {
  const pos = [], col = [], si = [], sw = [], idx = [];
  const last = rings.length - 1;
  rings.forEach(([y, rx, rz, hex, b0, b1 = 0, w = 0, x = 0, z = 0, sq = 1], r) => {
    _col.set(hex);
    for (let k = 0; k < seg; k++) {
      const a = (k / seg) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
      pos.push(x + Math.sign(c) * Math.abs(c) ** sq * rx, y, z + Math.sign(s) * Math.abs(s) ** sq * rz);
      col.push(_col.r, _col.g, _col.b, gl);
      si.push(b0, b1, 0, 0); sw.push(1 - w, w, 0, 0);
      if (r < last) {
        const i = r * seg + k, j = r * seg + ((k + 1) % seg);
        idx.push(i, i + seg, j, j, i + seg, j + seg);
      }
    }
  });
  // rings may run downwards (limbs) or upwards (torso): keep the faces outside
  if (rings[last][0] < rings[0][0]) for (let i = 0; i < idx.length; i += 3) [idx[i + 1], idx[i + 2]] = [idx[i + 2], idx[i + 1]];
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  smoothNormals(g);
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 4));
  g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4));
  g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
  return g;
}
// Details that lie on the chest follow its curve: a ribbon through [x, y] points on the front of the torso.
function chestMapper(rings) {
  return (x, y) => {
    let i = 0;
    while (i < rings.length - 2 && rings[i + 1][0] < y) i++;
    const [y0, rx0, rz0] = rings[i], [y1, rx1, rz1] = rings[i + 1];
    const t = Math.min(1, Math.max(0, (y - y0) / (y1 - y0 || 1))), rx = rx0 + (rx1 - rx0) * t, rz = rz0 + (rz1 - rz0) * t;
    const c = Math.min(0.96, Math.abs(x) / rx) ** (1 / 0.86); // the torso's rings are slightly squared
    return rz * Math.sqrt(1 - c * c) ** 0.86;
  };
}
function ribbon(front, pts, width, hex, off = 0.35, gl = SATIN) {
  const pos = [], idx = [];
  const fine = [];
  for (let i = 0; i < pts.length - 1; i++) for (let k = 0; k < 4; k++) fine.push(pts[i].map((v, c) => v + (pts[i + 1][c] - v) * (k / 4)));
  fine.push(pts[pts.length - 1]);
  fine.forEach(([x, y, w = 1], i) => {
    const [ax, ay] = fine[Math.max(0, i - 1)], [bx, by] = fine[Math.min(fine.length - 1, i + 1)];
    const d = Math.hypot(bx - ax, by - ay) || 1, nx = (-(by - ay) / d) * width * w * 0.5, ny = ((bx - ax) / d) * width * w * 0.5;
    for (const s of [-1, 1]) pos.push(x + nx * s, y + ny * s, front(x + nx * s, y + ny * s) + off);
    if (i) { const k = i * 2; idx.push(k - 2, k, k - 1, k - 1, k, k + 1); }
  });
  const n = pos.length / 3, both = [...idx, ...idx.map((_, i) => n + idx[i - (i % 3) + 2 - (i % 3)])]; // seen from either side
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([...pos, ...pos], 3));
  g.setIndex(both);
  g.computeVertexNormals();
  return bindTo(paint(g, hex, gl), () => [B.torso]);
}
// A shell of hair around the skull: the upper part of an ellipsoid, tipped back to clear the forehead.
function hairCap(k, hex, tip = -0.42, cover = 1.72, y = 72.4, z = -0.4) {
  const g = new THREE.SphereGeometry(1, 16, 8, 0, Math.PI * 2, 0, cover);
  g.scale(9.7 * k, 10.4 * k, 9.8 * k);
  return place(paint(g, hex, SATIN), 0, y, z, tip);
}

// ------------------------------------------------------------------- hands ----
// Hanging, palm towards the thigh, thumb forward. `side` is +1 for the left hand. Fingers are two bones long: relaxed
// they curl a little, in a fist they close around whatever the hand holds (its axis runs front to back).
function hand(side, x, y, skin, fist, k = 1) {
  const parts = [], palm = -side; // the palm looks at the body
  parts.push(pillow(3.9 * k, 7 * k, 6.6 * k, skin, x, y - 3.4 * k, 0.2, 0, 0, 0, 0.72, 0.2));
  const finger = (z, len, r, bend) => {
    let px = x - palm * 0.4 * k, py = y - 6 * k, a = bend[0];
    for (let i = 0; i < 2; i++) {
      const l = len * (i ? 0.85 : 1), nx = px + palm * Math.sin(a) * l, ny = py - Math.cos(a) * l;
      parts.push(place(paint(new THREE.CapsuleGeometry(r * (i ? 0.92 : 1), l, 1, 6), skin, 0.2), (px + nx) / 2, (py + ny) / 2, z, 0, 0, palm * a));
      px = nx; py = ny; a += bend[1];
    }
  };
  [[-2.4, 2.5, 0.86], [-0.85, 3, 0.95], [0.8, 3, 0.98], [2.4, 2.7, 0.92]].forEach(([z, l, r], i) =>
    finger(z * k, l * k, r * k, fist ? [1.25, 1.75] : [0.12 + i * 0.05, 0.42 + (3 - i) * 0.06]));
  // the thumb: out of the heel of the hand, across the fingers in a fist
  const t = fist ? [[0.6, -3, 3.1], [2.7, -5, 3.5], [3.6, -6.6, 1.6]] : [[0.3, -2, 2.9], [1, -4.4, 4.3], [1.5, -7, 4.6]];
  for (let i = 0; i < 2; i++) {
    const a = new THREE.Vector3(x + palm * t[i][0] * k, y + t[i][1] * k, t[i][2] * k), b = new THREE.Vector3(x + palm * t[i + 1][0] * k, y + t[i + 1][1] * k, t[i + 1][2] * k);
    const d = b.clone().sub(a), g = paint(new THREE.CapsuleGeometry((i ? 1 : 1.15) * k, d.length(), 1, 6), skin, 0.2);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.clone().normalize()));
    parts.push(g.translate(a.x + d.x / 2, a.y + d.y / 2, a.z + d.z / 2));
  }
  return parts;
}

// -------------------------------------------------------------------- heads ----
function face(o) {
  const { skin, hair, female } = o;
  const g = new THREE.SphereGeometry(1, 18, 13), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) { // a soft skull that narrows to the chin
    const y = p.getY(i), jaw = y < 0 ? 1 - (female ? 0.24 : 0.15) * y * y : 1;
    p.setXYZ(i, p.getX(i) * 9.1 * jaw, y * (y < 0 ? 9.6 : 10), p.getZ(i) * 9 * (y < 0 ? 1 - 0.06 * y * y : 1));
  }
  smoothNormals(g);
  const parts = [place(paint(g, skin, 0.24), 0, 72, 0)];
  const eye = o.boss ? 0.86 : female ? 1.12 : 1;
  for (const s of [-1, 1]) {
    parts.push(ell(1.3 * eye, 1.95 * eye, 0.6, '#ffffff', s * 3.5, 71.4, 8.15, -0.05, s * 0.36, 0, GLOSS));
    parts.push(ell(0.98 * eye, 1.6 * eye, 0.5, '#2a2430', s * 3.42, 71.3, 8.62, -0.05, s * 0.36, 0, GLOSS), sph(0.44, '#ffffff', s * 3.42 + 0.35, 72.1, 9.05));
    parts.push(place(paint(new THREE.CapsuleGeometry(o.boss ? 0.62 : 0.42, 2.5, 1, 6), o.brow || shade(hair, 0.8), MATTE), s * 3.6, o.boss ? 74.1 : 74.7, 8.25, 0, s * 0.36, Math.PI / 2 + s * (o.boss ? 0.3 : -0.1)));
    parts.push(ell(1.5, 2.3, 1.1, skin, s * 9, 71, -0.6, 0, 0, s * 0.12), ell(0.8, 1.4, 0.5, shade(skin, 0.8), s * 9.7, 71, 0.1, 0, 0, s * 0.12));
    if (female) parts.push(ell(1.5, 0.85, 0.35, mix(skin, '#ff7d86', 0.45), s * 5.4, 68.4, 6.95, 0, s * 0.7), ell(1.7, 0.42, 0.5, '#2a2430', s * 3.7, 73, 8.3, 0, s * 0.4, s * 0.16));
  }
  parts.push(ell(1.05, 0.95, 1, shade(skin, 0.94), 0, 69.4, 9.1));
  if (o.mouth === 'smirk') parts.push(place(paint(new THREE.CapsuleGeometry(0.34, 3, 1, 6), '#7a3a36', MATTE), 0.7, 66.4, 8.15, 0, 0.08, Math.PI / 2 + 0.2));
  else if (o.boss) parts.push(place(paint(new THREE.CapsuleGeometry(0.36, 3, 1, 6), '#6b3a36', MATTE), 0, 66.2, 8.1, 0, 0, Math.PI / 2));
  else parts.push(place(paint(new THREE.TorusGeometry(1.7, 0.36, 5, 8, Math.PI * 0.8), '#8f3f3c', MATTE), 0, 67.7, 8.25, -0.1, 0, Math.PI * 1.1));
  if (o.glasses) for (const s of [-1, 1]) parts.push(place(paint(new THREE.TorusGeometry(2.5, 0.4, 5, 12), o.glasses, GLOSS), s * 3.6, 71.4, 9.1, 0, s * 0.3), rod([s * 6, 71.9, 8.6], [s * 9.2, 72.2, 0.6], 0.32, o.glasses));
  if (o.glasses) parts.push(cyl(0.34, 0.34, 2, o.glasses, 0, 71.6, 9.6, 5, 0, 0, Math.PI / 2, GLOSS));
  return parts;
}
// [rigid hair, swinging hair]; `hat` leaves out what would poke through one
function hairStyle(style, female, hex, hat) {
  const dark = shade(hex, 0.86), still = [], swing = [];
  if (female) {
    still.push(hairCap(1.07, hex, -0.4, 1.78));
    const fringe = (list) => list.forEach(([x, y, r, l, a]) => still.push(ell(r, l, 1.5, hex, x, y, 8 - Math.abs(x) * 0.33, 0.35, x * 0.1, a)));
    if (style === 0) { // high ponytail
      fringe([[-3.6, 78.4, 4.6, 2.6, 0.45], [3.4, 78.8, 4.2, 2.3, -0.5]]);
      still.push(ell(1.3, 5, 1.6, hex, -8.6, 71, 4.2, 0, 0, 0.08), ell(1.3, 5, 1.6, hex, 8.6, 71, 4.2, 0, 0, -0.08), cyl(2.6, 2.6, 2.2, '#ff6b4e', 0, 80, -8.4, 9, -0.9));
      swing.push(ell(4.4, 9, 4.2, hex, 0, 74, -14, 0.35), ell(3, 7, 2.9, dark, 0, 64.5, -16, 0.1));
    } else if (style === 1) { // bob
      fringe([[-4.6, 77.6, 3.4, 3, 0.2], [0, 78, 3.6, 3, 0], [4.6, 77.6, 3.4, 3, -0.2]]);
      still.push(pillow(22, 18, 15, hex, 0, 70, -4.6, 0, 0, 0, 0.7, SATIN), ell(2.7, 7.4, 4.4, hex, -9.6, 68.6, 2.2, 0, 0, -0.06), ell(2.7, 7.4, 4.4, hex, 9.6, 68.6, 2.2, 0, 0, 0.06));
    } else if (style === 2) { // twin tails
      fringe([[-3.4, 78, 4.2, 2.7, 0.3], [3.4, 78, 4.2, 2.7, -0.3]]);
      for (const s of [-1, 1]) { still.push(sph(2.4, '#ffd84d', s * 9.8, 76, -4)); swing.push(ell(3.4, 9.5, 3.4, hex, s * 13, 67, -5, 0, 0, s * 0.28), sph(2.2, dark, s * 15.4, 58.4, -5)); }
    } else if (style === 3) { // long and loose
      fringe([[-4.4, 78, 4.4, 2.6, 0.55], [3, 79, 5, 2.3, -0.35]]);
      still.push(ell(2.3, 8.6, 3.6, hex, -9.4, 67, 2, 0, 0, -0.03), ell(2.3, 8.6, 3.6, hex, 9.4, 67, 2, 0, 0, 0.03));
      swing.push(pillow(20, 32, 7, hex, 0, 62, -9.4, 0.1, 0, 0, 0.62, SATIN));
    } else if (style === 4) { // bun and a pin
      fringe([[-3.8, 78.2, 4.4, 2.5, 0.5], [3.8, 78.6, 4, 2.3, -0.5]]);
      if (!hat) still.push(sph(5, hex, 0, 84.4, -4.6, 1, 0.9, 1), cyl(2.9, 3.4, 1.8, dark, 0, 81.2, -4, 9, -0.4), cyl(0.4, 0.4, 15, '#f2c744', 0, 85, -4.6, 5, 0, 0, 1.2, GLOSS), sph(1.2, '#4fc49a', 7.2, 87.8, -4.6, 1, 1, 1, GLOSS));
      else still.push(sph(4.2, hex, 0, 68, -10.4));
    } else { // short curls
      for (let i = 0; i < 13; i++) { const a = i * 2.4, r = 3 + i * 0.52; if (hat && i < 7) continue; still.push(sph(3.9, i % 3 ? hex : dark, Math.cos(a) * r, 81 - i * 0.62, Math.sin(a) * r * 0.9 - 1.4)); }
    }
    return [still, swing];
  }
  if (style === 5) { // the crown went to the last release
    still.push(hairCap(1.03, hex, -0.95, 1.62, 70.6, -1.2));
    return [still, swing];
  }
  still.push(hairCap(1.05, style === 3 ? dark : hex, -0.44, 1.7));
  for (const s of [-1, 1]) still.push(ell(1, 3.2, 1.9, style === 3 ? dark : hex, s * 8.9, 73, 2.2)); // sideburns
  if (style === 0) still.push(ell(6.2, 2.8, 4, hex, -2.6, 80.2, 5.4, 0.35, 0.2, 0.32), ell(4.4, 2.4, 3.4, hex, 5, 80, 4.4, 0.3, -0.3, -0.5));
  else if (style === 1) { if (!hat) still.push(pillow(14, 8, 12, hex, 0, 83, 2.6, 0.22, 0, 0, 0.7, SATIN), ell(5.6, 3, 3, hex, 0, 82.4, 7.4, 0.5)); else still.push(ell(5.6, 2, 2.4, hex, 0, 79, 7, 0.4)); }
  else if (style === 2) for (let i = 0; i < 12; i++) { const a = i * 2.4, r = 2.6 + i * 0.55; if (hat && i < 7) continue; still.push(sph(3.5, i % 3 ? hex : dark, Math.cos(a) * r, 82 - i * 0.6, Math.sin(a) * r * 0.9 - 0.6)); }
  else if (style === 3) { if (!hat) still.push(hairCap(1.09, hex, -0.3, 0.95), sph(4, hex, 0, 82.6, -6, 1, 0.95, 1), cyl(2.2, 2.6, 1.6, '#ff6b4e', 0, 80.6, -4.4, 8, -0.7)); }
  else if (style === 4) still.push(ell(3.4, 4.6, 2, hex, -4.2, 78.6, 6.8, 0.3, -0.2, 0.55), ell(3.4, 4.6, 2, hex, 4.2, 78.6, 6.8, 0.3, 0.2, -0.55)); // curtains
  return [still, swing];
}
const HAT_ROLES = new Set(['dev', 'mkt', 'dsg', 'ts', 'bv', 'kt', 'tv']);
function roleGear(role) { // what gives the job away
  const y = 81;
  switch (role) {
    case 'it': return [place(paint(new THREE.TorusGeometry(10.8, 0.9, 6, 14, Math.PI), '#3b4453', SATIN), 0, 72, 0), ...[-1, 1].flatMap((s) => [cyl(3.7, 3.7, 3, '#ff6b4e', s * 10.8, 71, 0, 10, 0, 0, Math.PI / 2), cyl(2.6, 2.6, 3.6, '#3b4453', s * 10.9, 71, 0, 10, 0, 0, Math.PI / 2)]), rod([10.4, 69, 1.6], [4.6, 65.6, 9], 0.45, '#3b4453'), sph(1.2, '#3b4453', 4.4, 65.6, 9.1)];
    case 'dev': return [hairCap(1.13, '#46689b', -0.24, 1.38, 73.4), place(paint(new THREE.TorusGeometry(10.4, 1.5, 6, 18), '#38547f', MATTE), 0, 76, 0.2, Math.PI / 2 - 0.24), sph(2.6, '#f3f1ec', 0, 85.6, -2.6)];
    case 'mkt': case 'dsg': { const c = role === 'mkt' ? '#d8473a' : '#3f7fc4'; return [ell(11.4, 3.8, 11, c, 1.6, y + 1.4, -1.4, -0.2, 0, -0.2, MATTE), cyl(9.4, 9.4, 1.8, shade(c, 0.75), 0, y - 1.4, -0.8, 14, -0.2), cyl(0.5, 0.6, 2.4, shade(c, 0.75), 2.4, y + 5.8, -2)]; }
    case 'ts': return [hairCap(1.12, '#3aa0ff', -0.2, 1.3, 73.6), box(13, 1, 7, '#ff6b4e', 0, 77.4, 11, 0.14), cyl(0.5, 0.5, 5, '#e8edf2', 0, 87, -2, 6), box(15, 0.8, 2.8, '#ffd84d', 0, 89.6, -2, 0, 0.5), box(2.8, 0.8, 15, '#ff6b4e', 0, 89.7, -2, 0, 0.5), sph(1.2, '#ffffff', 0, 90, -2)];
    case 'bv': return [cyl(11.2, 10.2, 4.4, '#24365e', 0, y - 0.6, -0.6, 16, -0.12), ell(12, 3, 11.8, '#2f4778', 0, y + 3, -0.8, -0.12), box(14, 1, 7, '#1b2540', 0, y - 2.6, 10, 0.24, 0, 0, GLOSS), sph(1.8, '#f2c744', 0, y + 0.4, 10, 1, 1.2, 0.6, GLOSS)];
    case 'kt': return [place(paint(new THREE.TorusGeometry(9.9, 1.2, 6, 18), '#2f8f5a', SATIN), 0, 77, 0, Math.PI / 2 - 0.12), box(17, 0.9, 8, '#5cc48a', 0, 77.2, 11.6, 0.2, 0, 0, GLOSS)];
    case 'tv': return [hairCap(1.13, '#f0b73a', -0.34, 1.5, 73.2), pillow(7, 4, 3, '#f0b73a', 0, 74, -11.4), sph(0.9, '#ffffff', 4, 81, 5), sph(0.9, '#ffffff', -4, 82, 4), sph(0.9, '#ffffff', 0, 79, 8.4)];
    default: return [];
  }
}

// ------------------------------------------------------------------- bodies ----
function bodyParts(L) {
  const { skin, top, pants, female } = L;
  const W = L.wide || 1, belly = L.belly || 0, sh = female ? 10.4 : 11.8 * W;
  const parts = [];
  // torso, from the hem up; the pelvis below it belongs to the hips so that bending does not pull the legs
  const chest = female
    ? [[35.6, 9.7, 7.3], [41, 7.9, 6], [46, 8.3, 6.2], [51, 9.5, 7.2], [55, 9.9, 6.7], [58.6, 9.1, 5.6], [61, 5.4, 4.4], [62.6, 3.8, 3.8]]
    : [[35.6, 10.2 * W + belly * 0.4, 7.3 + belly], [41, 9.6 * W + belly * 0.5, 6.7 + belly * 1.1], [46, 10.2 * W + belly * 0.3, 6.9 + belly * 0.8], [51.5, 11.4 * W, 7.4 + belly * 0.3], [56, 11.9 * W, 7], [59.6, 10.4 * W, 5.8], [61.6, 6.2, 4.7], [63, 4.2, 4]];
  const front = chestMapper(chest);
  const inner = L.vest || top; // the sleeves' shirt shows at the collar when a vest or jacket covers the chest
  parts.push(loft([...chest.map(([y, rx, rz], i) => [y, rx, rz, i < 6 ? inner : top, B.torso, B.hips, i === 0 ? 0.6 : i === 1 ? 0.2 : 0, 0, 0, 0.86])], 16));
  parts.push(loft([[66.5, 3.6, 3.6, skin, B.head], [62, 3.7, 3.7, skin, B.torso, B.head, 0.4], [59, 4, 3.8, skin, B.torso]], 10));
  parts.push(loft([[38.4, 7 * W, 5 + belly * 0.5, pants, B.hips], [36.5, 9 * (female ? 1 : W), 6.3 + belly * 0.8, pants, B.hips], [33, 9.7 * (female ? 1 : W), 6.6, pants, B.hips], [30, 7.4, 5.4, pants, B.hips], [28.6, 3.5, 3, pants, B.hips]], 14));
  // collar
  parts.push(...rigid(B.torso, [place(paint(new THREE.TorusGeometry(4.5, 1.15, 6, 14), L.collar || shade(top, 1.1), MATTE), 0, 61.8, 0.5, Math.PI / 2 + 0.2)]));

  // arms
  const k = female ? 0.84 : 1, sleeve = L.sleeve || 'long';
  const [sx, sy] = [sh, 57];
  for (const s of [1, -1]) {
    const [a, f] = s > 0 ? [B.armL, B.foreL] : [B.armR, B.foreR], x = s * sx, c = L.arms || top;
    const r = (y, rad, hex, b0 = a, b1 = 0, w = 0, dx = 0) => [y, rad * k, rad * k * 0.98, hex, b0, b1, w, x + s * dx];
    const rings = [r(61, 0.05, c, B.torso, 0, 0, -2.4), r(60.9, 1.6, c, B.torso, 0, 0, -2.2), r(60.3, 3.6, c, B.torso, a, 0.55, -1.2), r(57.4, 4.9, c, a, B.torso, 0.18, -0.2), r(53, 4.6, c)];
    if (sleeve === 'short') rings.push(r(49.6, 4.8, c), r(49.4, 4, shade(c, 0.8)), r(49.4, 3.3, skin), r(46.4, 3.2, skin, a, f, 0.45), r(43.6, 3.25, skin, f, a, 0.15), r(39, 2.9, skin, f), r(34.6, 2.15, skin, f), r(33, 2, skin, f));
    else if (sleeve === 'rolled') rings.push(r(48.4, 4.2, c, a, f, 0.2), r(46, 4.1, c, a, f, 0.5), r(43.6, 4.1, c, f, a, 0.15), r(42.4, 4.35, shade(c, 1.12), f), r(40.6, 4.35, shade(c, 1.12), f), r(40.4, 3.1, skin, f), r(38, 2.8, skin, f), r(34.6, 2.15, skin, f), r(33, 2, skin, f));
    else rings.push(r(48.4, 4.2, c, a, f, 0.2), r(46, 4, c, a, f, 0.5), r(43.6, 3.95, c, f, a, 0.15), r(39, 3.6, c, f), r(36.4, 3.4, c, f), r(36.4, 3.5, L.cuff || shade(c, 1.12), f), r(34.8, 3.4, L.cuff || shade(c, 1.12), f), r(34.7, 2.2, skin, f), r(33, 2, skin, f));
    parts.push(loft(rings, 10));
    const fist = s < 0 || L.boss;
    parts.push(...rigid(s < 0 ? B.handR : B.foreL, hand(s, x, 34.4, skin, fist, female ? 0.86 : L.boss ? 1.12 : 1)));
  }
  if (L.watch) parts.push(...rigid(B.foreL, [cyl(2.6 * k, 2.6 * k, 1.8, '#3b4453', sx, 35.6, 0, 10), box(1.4, 2.6, 2.6, '#7fe3d3', sx + 2.3 * k, 35.6, 0, 0, 0, 0, GLOSS)]));

  // legs
  const lk = female ? 0.86 : 1, lx = female ? 4.3 : 4.9;
  for (const s of [1, -1]) {
    const [t, n, ft] = s > 0 ? [B.legL, B.shinL, B.footL] : [B.legR, B.shinR, B.footR], x = s * lx;
    const c = L.skirt ? L.tights || skin : pants;
    const r = (y, rad, hex, b0, b1 = 0, w = 0) => [y, rad * lk, rad * lk, hex, b0, b1, w, x];
    parts.push(loft([r(36, 3.4, pants, B.hips), r(33.4, 5, c, t, B.hips, 0.5), r(29, 5.2, c, t), r(23, 4.7, c, t, n, 0.08), r(18.6, 4.4, c, t, n, 0.5), r(15, 4.3, c, n, t, 0.1), r(10, L.skirt ? 3.5 : 4.2, c, n),
      ...(L.skirt ? [r(5, 2.7, c, n), r(3, 2.6, c, n)] : [r(5.4, 4.4, c, n), r(5.2, 4.5, shade(c, 0.78), n), r(4.2, 4.4, shade(c, 0.78), n), r(4, 2.6, shade(c, 0.6), n)])], 10));
    const shoe = L.shoe || '#f3f1ec', sole = L.sole || '#ffffff', fk = female ? 0.86 : 1;
    parts.push(...rigid(ft, [pillow(8 * fk, 7 * fk, 15.4 * fk, shoe, x, 3.7 * fk, 2.6, 0, 0, 0, 0.62, SATIN), pillow(8.5 * fk, 2.6, 15.9 * fk, sole, x, 1.3, 2.6, 0, 0, 0, 0.55, SATIN), ...(L.sneaker ? [0, 1].map((i) => box(4 * fk, 0.8, 1.2, L.sneaker, x, (6.7 - i * 0.7) * fk, (4 + i * 2.2) * fk, 0.3)) : [])]));
  }
  if (L.skirt) {
    const c = L.skirt, legs = (g) => bindTo(g, (x, y) => [B.hips, x > 0 ? B.legL : B.legR, Math.min(0.95, Math.max(0, (37 - y) / 8.5))]);
    parts.push(legs(loft([[38.4, 6.6, 4.8, c, 0], [35, 9.5, 6.9, c, 0], [28, 10.8, 7.8, c, 0], [21.5, 11.4, 8.4, c, 0], [21.4, 10.6, 7.6, shade(c, 0.6), 0], [26, 9, 6.4, shade(c, 0.6), 0]], 16)));
  }
  return { parts, front };
}

function dress(L, front) { // what is worn over the chest
  const rib = (pts, w, hex, off, gl) => ribbon(front, pts, w, hex, off, gl), out = [];
  const badge = () => out.push(rib([[-4.6, 60], [-3.6, 52], [-3, 47]], 0.8, L.lanyard, 0.5), rib([[4.6, 60], [1, 52], [-3, 47]], 0.8, L.lanyard, 0.5), rib([[-3, 47], [-3, 41.4]], 4.4, '#ffffff', 0.7), rib([[-3, 45.6], [-3, 43.6]], 2.4, '#46689b', 0.85));
  const tie = (hex, end = 41.4) => out.push(rib([[0, 60.4, 0.8], [0, 58.6, 0.7]], 3.2, shade(hex, 0.85), 0.95), rib([[0, 58.4, 0.6], [0, end + 4, 1.05], [0, end, 0.3]], 3.6, hex, 0.62));
  const open = (cloth, lapel, down = 37) => { // an open jacket or vest: the shirt shows in a V
    out.push(rib([[0, 60.6, 0.62], [0, 54, 0.62], [0, 48, 0.06]], 10, L.shirt || '#ffffff', 0.25, MATTE));
    for (const s of [-1, 1]) out.push(rib([[s * 5, 60, 0.7], [s * 4.6, 55, 1.2], [s * 0.7, 47.4, 0.3]], 3.4, lapel, 0.75), rib([[s * 0.5, 47], [s * 0.5, down]], 0.5, shade(cloth, 0.7), 0.4));
    for (const y of [45, 41]) out.push(...rigid(B.torso, [sph(0.7, L.button || '#e8d3a0', 1.2, y, front(1.2, y) + 0.5, 1, 1, 0.5, GLOSS)]));
  };
  const placket = () => { out.push(rib([[0, 60], [0, 37]], 2, shade(L.top, 1.12), 0.25, MATTE)); for (const y of [55, 50, 45, 40]) out.push(...rigid(B.torso, [sph(0.5, '#ffffff', 0, y, front(0, y) + 0.5, 1, 1, 0.5)])); };
  switch (L.outfit) {
    case 'tie': placket(); tie(L.accent); badge(); break;
    case 'hoodie':
      out.push(...rigid(B.torso, [place(paint(new THREE.TorusGeometry(6.6, 2.5, 7, 14), shade(L.top, 0.86), MATTE), 0, 60.6, -2, Math.PI / 2 - 0.5)]));
      out.push(rib([[-2, 58.6], [-2.4, 50]], 0.8, '#ffffff', 0.6), rib([[2, 58.6], [2.3, 52]], 0.8, '#ffffff', 0.6), rib([[-6, 42], [6, 42]], 6.4, shade(L.top, 0.86), 0.5, MATTE));
      break;
    case 'vest': open(L.vest, shade(L.vest, 1.25)); if (L.accent) tie(L.accent, 48.4); break;
    case 'blazer': open(L.top, shade(L.top, 0.8)); if (L.accent) tie(L.accent, 48.4); break;
    case 'polo': out.push(rib([[0, 60], [0, 52]], 2.4, shade(L.top, 1.18), 0.3), rib([[-9, 50.4], [0, 50.4], [9, 50.4]], 3, L.accent, 0.25, MATTE)); badge(); break;
    case 'stripes': for (const y of [55, 50, 45, 40]) out.push(rib([[-9.4, y], [-4, y], [4, y], [9.4, y]], 1.9, '#ffffff', 0.2, MATTE)); break;
    case 'blouse': placket(); out.push(...rigid(B.torso, [ell(2.8, 1.5, 1, L.accent, -2.5, 58.4, front(0, 58) + 0.8, 0, 0, 0.35), ell(2.8, 1.5, 1, L.accent, 2.5, 58.4, front(0, 58) + 0.8, 0, 0, -0.35), sph(1.1, shade(L.accent, 0.8), 0, 58.4, front(0, 58) + 1.2)])); break;
    case 'bow': open(L.top, shade(L.top, 0.7)); out.push(...rigid(B.torso, [ell(3.4, 2.1, 1.2, L.accent, -3, 58.4, front(0, 58) + 1.4, 0, 0, 0.3, GLOSS), ell(3.4, 2.1, 1.2, L.accent, 3, 58.4, front(0, 58) + 1.4, 0, 0, -0.3, GLOSS), sph(1.4, shade(L.accent, 0.75), 0, 58.4, front(0, 58) + 1.8)])); break;
  }
  return out;
}

function lookOf(p) {
  const id = Math.abs(p.id | 0);
  if (p.gender === 'boss') return { boss: true, skin: '#eec39c', hair: '#d3d9e1', brow: '#8b94a2', top: '#26314a', pants: '#1f2840', collar: '#f6f7f9', shirt: '#f6f7f9', cuff: '#f6f7f9', outfit: 'blazer', accent: '#b3202c', shoe: '#1a1d26', sole: '#0f1118', wide: 1.1, mouth: 'smirk', who: 'VKL' };
  if (p.mini === 'TML') return { boss: true, skin: '#e2ab7f', hair: '#9a9592', top: '#e9dcc3', vest: '#7a4f33', arms: '#e9dcc3', pants: '#3b3129', shirt: '#e9dcc3', outfit: 'vest', accent: '#c98a2b', shoe: '#4a2f1e', sole: '#2b1c12', wide: 1.08, belly: 3, who: 'TML' };
  if (p.mini === 'DMM') return { boss: true, skin: '#f0c8a4', hair: '#25212e', top: '#5e3f7d', pants: '#33254a', collar: '#ffffff', shirt: '#ffffff', cuff: '#ffffff', outfit: 'bow', accent: '#d8313c', shoe: '#1a1d26', sole: '#0f1118', wide: 1.2, belly: 2, who: 'DMM' };
  if (p.mini) return { boss: true, skin: '#eec39c', hair: '#f3f4f6', brow: '#d9dce2', top: '#e6ebf1', vest: '#2b3a4e', arms: '#e6ebf1', pants: '#39424f', shirt: '#ffffff', outfit: 'vest', accent: '#2f8f5a', glasses: '#58606d', shoe: '#2b2f38', sole: '#14161b', wide: 1.02, who: 'PROFK' };
  const female = p.gender === 'f', H = (salt, n) => hash(id, salt) % n;
  const top = '#' + new THREE.Color().setHSL((((p.hue || 0) % 360) + 360) % 360 / 360, 0.62, 0.54).getHexString(); // the player's own colour
  const kind = H(3, 5);
  const L = {
    female, top, skin: SKIN[id % SKIN.length], hair: HAIR[H(1, HAIR.length)], pants: PANTS[H(2, PANTS.length)], style: (id + H(9, 2) * 3) % 6,
    accent: ['#d8473a', '#2f3a52', '#f0b73a', '#2f8f8a'][H(4, 4)], lanyard: ['#ff6b4e', '#3f7fc4', '#f0b73a'][H(5, 3)], watch: H(6, 3) === 0,
    glasses: p.role === 'dev' || H(7, 4) === 0 ? ['#3b4453', '#8a3b3b', '#2f6f6a'][H(8, 3)] : null,
    shoe: ['#f3f1ec', '#ff6b4e', '#3b4453', '#ffd84d'][H(10, 4)], sole: '#ffffff', sneaker: '#ffffff', sleeve: ['long', 'rolled', 'short'][H(11, 3)],
  };
  if (female) {
    L.outfit = ['blouse', 'hoodie', 'blazer', 'stripes', 'vest'][kind];
    if (H(12, 2) || kind === 0) { L.skirt = ['#3a4666', '#5b3d4c', '#4a4a52', '#31545a'][H(13, 4)]; L.pants = L.skirt; L.tights = H(14, 2) ? '#3b3f4c' : null; L.sneaker = null; L.shoe = ['#2f3440', '#a8453b', '#e9dcc3'][H(15, 3)]; L.sole = shade(L.shoe, 0.7); }
  } else L.outfit = ['tie', 'hoodie', 'polo', 'stripes', 'vest'][kind];
  if (L.outfit === 'vest') Object.assign(L, { vest: '#3a4356', arms: top, shirt: top, collar: shade(top, 1.1), accent: female ? null : L.accent });
  if (L.outfit === 'blazer') Object.assign(L, { shirt: '#fbf8f0', accent: null, sleeve: 'rolled' });
  if (L.outfit === 'hoodie') L.sleeve = 'long';
  if (L.outfit === 'polo') L.sleeve = 'short';
  return L;
}

const JOINTS = (L) => { // rest positions; the parent of each bone
  const sx = L.female ? 10.4 : 11.8 * (L.wide || 1), lx = L.female ? 4.3 : 4.9;
  return [
    ['hips', null, 0, 34, 0], ['torso', null, 0, 38, 0], ['head', 'torso', 0, 62.5, 0],
    ['armL', 'torso', sx, 57, 0], ['foreL', 'armL', sx, 46, 0], ['armR', 'torso', -sx, 57, 0], ['foreR', 'armR', -sx, 46, 0], ['handR', 'foreR', -sx, 34, 0],
    ['legL', null, lx, 34, 0], ['shinL', 'legL', lx, 18.6, 0], ['footL', 'shinL', lx, 4.5, 0],
    ['legR', null, -lx, 34, 0], ['shinR', 'legR', -lx, 18.6, 0], ['footR', 'shinR', -lx, 4.5, 0],
    ['hair', 'head', 0, 78, -8],
  ];
};

export function makeCharacter(p, material) {
  const L = lookOf(p);
  const hat = HAT_ROLES.has(p.role) && !L.boss;
  const { parts, front } = bodyParts(L);
  parts.push(...dress(L, front), ...rigid(B.head, face(L)));
  if (L.who === 'VKL') {
    const H = L.hair, D = shade(H, 0.86), M = '#9aa7b8';
    parts.push(...rigid(B.head, [hairCap(1.08, H, -0.5, 1.76), ell(5, 3.4, 5.4, H, -3.6, 81.4, 3.4, -0.25, 0, 0.25), ell(5, 3.4, 5.4, H, 3.6, 81.6, 3, -0.25, 0, -0.25), ell(3.4, 2, 5, D, 0, 83, 1, -0.2), pillow(16, 9, 6, H, 0, 66.5, -8.4, 0.2, 0, 0, 0.7, SATIN), ell(1.1, 4, 2, D, -9, 72, 2.4), ell(1.1, 4, 2, D, 9, 72, 2.4)]));
    parts.push(...rigid(B.torso, [box(4.6, 1, 0.8, '#f2c744', 0, 51, front(0, 51) + 1.1, 0, 0, 0, GLOSS), box(4, 2.4, 0.6, '#b3202c', 7, 53, front(7, 53) + 0.5, 0, 0.5, 0.1)]));
    // the bad leg, his right: a hinged steel brace strapped over the trousers, and a built-up shoe
    parts.push(...rigid(B.legR, [cyl(5.7, 5.5, 3, M, -4.9, 27, 0, 12, 0, 0, 0, GLOSS), box(1.3, 12, 2.4, M, -10.4, 23.4, 0, 0, 0, 0, GLOSS), box(1.3, 12, 2.4, M, 0.2, 23.4, 0, 0, 0, 0, GLOSS)]));
    parts.push(...rigid(B.shinR, [cyl(2.2, 2.2, 1.8, '#dfe5ec', -10.8, 18.6, 0, 10, 0, 0, Math.PI / 2, GLOSS), cyl(2.2, 2.2, 1.8, '#dfe5ec', 0.6, 18.6, 0, 10, 0, 0, Math.PI / 2, GLOSS), box(1.3, 13, 2.4, M, -10, 11.4, 0, 0, 0, 0, GLOSS), box(1.3, 13, 2.4, M, 0, 11.4, 0, 0, 0, 0, GLOSS), cyl(5.2, 5.2, 3, M, -4.9, 10, 0, 12, 0, 0, 0, GLOSS)]));
  } else if (L.who === 'TML') {
    parts.push(...rigid(B.head, [hairCap(1.04, L.hair, -0.85, 1.6, 71.4, -1), ell(4.6, 2, 3, L.hair, -3.8, 80.4, 4.4, 0.4, 0.2, 0.25), ell(1.1, 3.6, 2, L.hair, -9, 72.6, 1.8), ell(1.1, 3.6, 2, L.hair, 9, 72.6, 1.8)]));
  } else if (L.who === 'DMM') {
    const H = L.hair;
    parts.push(...rigid(B.head, [hairCap(1.06, H, -0.5, 1.72), ell(9, 2.6, 6, H, 0, 80.8, 2.4, -0.05, 0, 0, GLOSS), ell(1.1, 3.8, 2, H, -9, 72.8, 2), ell(1.1, 3.8, 2, H, 9, 72.8, 2),
      place(paint(new THREE.CapsuleGeometry(0.55, 2.9, 1, 6), H, SATIN), -1.9, 68, 8.75, 0, -0.2, Math.PI / 2 + 0.3), place(paint(new THREE.CapsuleGeometry(0.55, 2.9, 1, 6), H, SATIN), 1.9, 68, 8.75, 0, 0.2, Math.PI / 2 - 0.3)]));
  } else if (L.who === 'PROFK') {
    const H = L.hair;
    parts.push(...rigid(B.head, [hairCap(1.07, H, -0.48, 1.74), sph(4.8, H, 0, 84, -5.4, 1, 0.9, 1), cyl(2.7, 3, 1.8, '#2f8f5a', 0, 80.8, -4.6, 9, -0.5), ell(4.4, 2.4, 3, H, -4, 80, 5, 0.4, 0.2, 0.4), ell(4.4, 2.4, 3, H, 4, 80, 5, 0.4, -0.2, -0.4)]));
  } else {
    const [still, swing] = hairStyle(L.style, L.female, L.hair, hat);
    parts.push(...rigid(B.head, still), ...rigid(B.hair, swing), ...rigid(B.head, roleGear(p.role)));
  }
  const geometry = mergeGeometries(parts, false);

  const root = new THREE.Group(), bones = {}, list = [], at = {};
  for (const [name, parent, x, y, z] of JOINTS(L)) {
    const b = new THREE.Bone();
    const o = parent ? at[parent] : [0, 0, 0];
    b.position.set(x - o[0], y - o[1], z - o[2]);
    at[name] = [x, y, z];
    (parent ? bones[parent] : root).add(b);
    bones[name] = b;
    list.push(b);
  }
  const mesh = new THREE.SkinnedMesh(geometry, material);
  mesh.castShadow = true;
  mesh.receiveShadow = false; // self-shadowing on small round shapes reads as dirt
  // a fixed generous bound: computing the posed one walks every vertex
  mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 46, 0), 95);
  root.add(mesh);
  root.updateMatrixWorld(true);
  const skeleton = new THREE.Skeleton(list);
  mesh.bind(skeleton);
  return { root, mesh, skeleton, bones };
}

// ------------------------------------------------------------ things in hand ----
// Shared by everyone, so they are marked and never disposed with a player. The origin is the grip and +z of the hand
// runs along the handle, towards the business end.
const shared = {};
const once = (key, make) => {
  if (!shared[key]) { shared[key] = make(); shared[key].userData.shared = true; }
  return shared[key];
};
const STEEL = '#ccd5e0', DARK = '#8492a6', GOLD = '#f2c744';
export const hammerGeometry = () => once('hammer', () => merge([
  cyl(1.2, 1.35, 19, '#7a4430', 0, 5, 0, 8), ...[-2, 2, 6, 10].map((y) => cyl(1.5, 1.5, 0.7, '#e8d3a0', 0, y, 0, 8)), sph(1.9, GOLD, 0, -5.4, 0, 1, 1, 1, GLOSS), cyl(2.2, 1.7, 1.8, DARK, 0, 13.4, 0, 8, 0, 0, 0, GLOSS),
  box(9.4, 9, 13.4, STEEL, 0, 18, 0, 0, 0, 0, GLOSS), box(10.6, 10.2, 3, DARK, 0, 18, 7.4, 0, 0, 0, GLOSS), box(10.6, 10.2, 3, DARK, 0, 18, -7.4, 0, 0, 0, GLOSS), box(9.9, 9.5, 1.4, GOLD, 0, 18, 4.6, 0, 0, 0, GLOSS), box(9.9, 9.5, 1.4, GOLD, 0, 18, -4.6, 0, 0, 0, GLOSS),
]).rotateX(Math.PI / 2));
export const cupGeometry = () => once('cup', () => merge([
  cyl(4.9, 3.5, 11, '#e3b27e', 0, 1, 0, 12, 0, 0, 0, SATIN), cyl(5.2, 5.2, 1.4, '#ffffff', 0, 7, 0, 12), ell(4.6, 2.4, 4.6, '#f4ede2', 0, 7.6, 0, 0, 0, 0, GLOSS), cyl(4.7, 4.3, 3.6, '#ff7fa6', 0, 1.6, 0, 12), pill(0.75, 9, '#ff6b4e', 1.4, 13, 0, 0, 0, -0.14),
  ...[0, 1, 2, 3, 4, 5].map((i) => sph(1, '#35211a', Math.cos(i * 1.05) * 3.3, -3 + (i % 2) * 1.3, Math.sin(i * 1.05) * 3.3)),
]));
export const taserGeometry = () => once('taser', () => merge([
  box(4, 8, 5, '#3b4453', 0, 0, 0), box(5.6, 8, 7, '#4b566a', 0, 7, 0), box(6.6, 5, 7.6, '#ffd84d', 0, 12.6, 0), box(2.6, 1.4, 1, '#ff6b4e', 0, 4, 3.4),
  cyl(0.8, 0.8, 6, '#dfe5ec', -2, 17.6, 0, 6, 0, 0, 0, GLOSS), cyl(0.8, 0.8, 6, '#dfe5ec', 2, 17.6, 0, 6, 0, 0, 0, GLOSS), sph(1.3, '#b9f4ff', -2, 21, 0), sph(1.3, '#b9f4ff', 2, 21, 0),
]));
export const caneGeometry = () => once('cane', () => merge([
  cyl(1.1, 0.85, 34, '#3a2417', 0, -17, 0, 8, 0, 0, 0, GLOSS), cyl(1.7, 1.7, 1.8, GOLD, 0, -1.4, 0, 8, 0, 0, 0, GLOSS), ell(1.9, 1.8, 4.4, GOLD, 0, 0.6, 1, 0.12, 0, 0, GLOSS), sph(2.1, GOLD, 0, 1.6, 4.4, 1, 1, 1, GLOSS), cyl(1.3, 1.4, 2, '#22242b', 0, -33.4, 0, 8),
]));
// a plain stand-in for the outline of an electrified body
export const shockGeometry = () => once('shock', () => new THREE.CapsuleGeometry(15, 40, 2, 6).translate(0, 46, 0));
