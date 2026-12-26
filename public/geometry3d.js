// Geometry kit for everything that is modelled in code: painted solids, soft shapes, skinned tubes and the shared
// "body" material. Every part is indexed and carries position, normal and a 4-component colour: rgb is the paint and
// alpha is the gloss (0 matte cloth or paper, 1 polished metal or plastic), so one material draws every surface.

import * as THREE from 'three';
import { mergeGeometries } from './vendor/BufferGeometryUtils.js';

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3(1, 1, 1);
const _c = new THREE.Color();

export const MATTE = 0.05;
export const SATIN = 0.4;
export const GLOSS = 0.75;

export function paint(geo, hex, gloss = 0.22) {
  _c.set(hex);
  const n = geo.attributes.position.count;
  const a = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) {
    a[i * 4] = _c.r; a[i * 4 + 1] = _c.g; a[i * 4 + 2] = _c.b; a[i * 4 + 3] = gloss;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(a, 4));
  geo.deleteAttribute('uv');
  return geo;
}
export function gloss(geo, value) {
  const c = geo.attributes.color;
  for (let i = 0; i < c.count; i++) c.setW(i, value);
  return geo;
}
export function place(geo, x, y, z, rx = 0, ry = 0, rz = 0) {
  _e.set(rx, ry, rz);
  _q.setFromEuler(_e);
  _p.set(x, y, z);
  _m.compose(_p, _q, _s);
  return geo.applyMatrix4(_m);
}
export function shade(hex, k) {
  return '#' + _c.set(hex).multiplyScalar(k).getHexString();
}
export function mix(a, b, t) {
  return '#' + _c.set(a).lerp(new THREE.Color(b), t).getHexString();
}

// A box with one chamfer per edge. Its 24 vertices keep the normals of their flat faces, so the chamfer shades as a
// smooth rounded edge: it looks like a box rounded in several steps for 44 triangles instead of about 300.
function bevelBox(w, h, d, r) {
  const pos = [], nor = [], idx = [];
  const half = [w / 2, h / 2, d / 2];
  // vertex id of the corner (sx, sy, sz) on the face of the given axis
  const id = (axis, sx, sy, sz) => axis * 8 + (sx > 0 ? 1 : 0) + (sy > 0 ? 2 : 0) + (sz > 0 ? 4 : 0);
  for (let axis = 0; axis < 3; axis++) {
    for (let k = 0; k < 8; k++) {
      const s = [k & 1 ? 1 : -1, k & 2 ? 1 : -1, k & 4 ? 1 : -1];
      for (let a = 0; a < 3; a++) {
        pos.push(s[a] * (half[a] - (a === axis ? 0 : r)));
        nor.push(a === axis ? s[a] : 0);
      }
    }
  }
  const tri = (a, b, c) => { // wind every triangle outwards: the solid is convex around the origin
    const [ax, ay, az, bx, by, bz, cx, cy, cz] = [a, b, c].flatMap((i) => pos.slice(i * 3, i * 3 + 3));
    const nx = (by - ay) * (cz - az) - (bz - az) * (cy - ay);
    const ny = (bz - az) * (cx - ax) - (bx - ax) * (cz - az);
    const nz = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
    if (nx * (ax + bx + cx) + ny * (ay + by + cy) + nz * (az + bz + cz) >= 0) idx.push(a, b, c);
    else idx.push(a, c, b);
  };
  const quad = (a, b, c, e) => { tri(a, b, c); tri(a, c, e); };
  const S = [-1, 1];
  for (const s of S) {
    quad(id(0, s, -1, -1), id(0, s, 1, -1), id(0, s, 1, 1), id(0, s, -1, 1));
    quad(id(1, -1, s, -1), id(1, 1, s, -1), id(1, 1, s, 1), id(1, -1, s, 1));
    quad(id(2, -1, -1, s), id(2, 1, -1, s), id(2, 1, 1, s), id(2, -1, 1, s));
    for (const t of S) {
      quad(id(0, s, t, -1), id(1, s, t, -1), id(1, s, t, 1), id(0, s, t, 1));
      quad(id(0, s, -1, t), id(2, s, -1, t), id(2, s, 1, t), id(0, s, 1, t));
      quad(id(1, -1, s, t), id(2, -1, s, t), id(2, 1, s, t), id(1, 1, s, t));
      for (const u of S) tri(id(0, s, t, u), id(1, s, t, u), id(2, s, t, u));
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setIndex(idx);
  return g;
}

// box: soft edges that catch the light (furniture). sbox: sharp (walls, thin sheets).
export const box = (w, h, d, hex, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, gl) => {
  const m = Math.min(w, h, d);
  const geo = m < 1.6 ? new THREE.BoxGeometry(w, h, d) : bevelBox(w, h, d, Math.min(3.2, m * 0.24));
  return place(paint(geo, hex, gl), x, y, z, rx, ry, rz);
};
export const sbox = (w, h, d, hex, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, gl) =>
  place(paint(new THREE.BoxGeometry(w, h, d), hex, gl), x, y, z, rx, ry, rz);
// A flat sheet facing +z before it is turned; two triangles for labels, paper and prints.
export const plate = (w, h, hex, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, gl) =>
  place(paint(new THREE.PlaneGeometry(w, h), hex, gl), x, y, z, rx, ry, rz);
export const cyl = (rt, rb, h, hex, x = 0, y = 0, z = 0, seg = 10, rx = 0, ry = 0, rz = 0, gl) =>
  place(paint(new THREE.CylinderGeometry(rt, rb, h, seg), hex, gl), x, y, z, rx, ry, rz);
export const sph = (r, hex, x = 0, y = 0, z = 0, sx = 1, sy = 1, sz = 1, gl) => {
  const g = new THREE.SphereGeometry(r, r < 2.5 ? 6 : 10, r < 2.5 ? 4 : 7);
  g.scale(sx, sy, sz);
  return place(paint(g, hex, gl), x, y, z);
};
export const ell = (a, b, c, hex, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, gl) => {
  const big = Math.max(a, b, c);
  const g = new THREE.SphereGeometry(1, big < 4 ? 8 : 12, big < 4 ? 5 : 8);
  g.scale(a, b, c);
  return place(paint(g, hex, gl), x, y, z, rx, ry, rz);
};
export const pill = (r, len, hex, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, gl) =>
  place(paint(new THREE.CapsuleGeometry(r, len, r < 2 ? 1 : 2, r < 2 ? 6 : 9), hex, gl), x, y, z, rx, ry, rz);
// A surface of revolution from [radius, height] pairs.
export const turned = (pts, hex, x = 0, y = 0, z = 0, seg = 14, gl) =>
  place(paint(new THREE.LatheGeometry(pts.map(([a, b]) => new THREE.Vector2(a, b)), seg), hex, gl), x, y, z);
// An upholstered cushion: a sphere squared off (e towards 0 is a box, 1 an ellipsoid).
export const pillow = (w, h, d, hex, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, e = 0.42, gl = MATTE) => {
  const g = new THREE.SphereGeometry(1, 16, 9);
  const p = g.attributes.position;
  const sq = (v, k) => Math.sign(v) * Math.abs(v) ** k;
  for (let i = 0; i < p.count; i++) p.setXYZ(i, (sq(p.getX(i), e) * w) / 2, (sq(p.getY(i), e * 1.5) * h) / 2, (sq(p.getZ(i), e) * d) / 2);
  smoothNormals(g);
  return place(paint(g, hex, gl), x, y, z, rx, ry, rz);
};
// A bent leaf: a pointed strip that arches up and droops, seen from both sides.
export const leaf = (len, wid, hex, x, y, z, yaw, up = 0.9, droop = 1.4) => {
  const pos = [], idx = [], n = 5;
  let px = 0, py = 0;
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const a = up - droop * t;
    const half = (wid / 2) * Math.sin(Math.PI * Math.min(1, t * 0.86 + 0.1));
    pos.push(px, py - half * 0.25, -half, px, py, 0, px, py - half * 0.25, half);
    px += (Math.cos(a) * len) / n;
    py += (Math.sin(a) * len) / n;
    if (i < n) {
      const k = i * 3;
      idx.push(k, k + 1, k + 3, k + 1, k + 4, k + 3, k + 1, k + 2, k + 4, k + 2, k + 5, k + 4);
    }
  }
  const v = pos.length / 3;
  const g = new THREE.BufferGeometry();
  // the underside is a second skin, so one-sided material still shows it
  g.setAttribute('position', new THREE.Float32BufferAttribute([...pos, ...pos], 3));
  g.setIndex([...idx, ...idx.map((_, i) => v + idx[i - (i % 3) + (2 - (i % 3))])]);
  g.computeVertexNormals();
  return place(paint(g, hex, 0.35), x, y, z, 0, yaw, 0);
};

// Normals shared by every vertex at the same position, whatever part of the index it belongs to.
export function smoothNormals(g) {
  const p = g.attributes.position, idx = g.index.array;
  const sum = new Map();
  const keys = new Array(p.count);
  for (let i = 0; i < p.count; i++) {
    keys[i] = Math.round(p.getX(i) * 50) + ',' + Math.round(p.getY(i) * 50) + ',' + Math.round(p.getZ(i) * 50);
    if (!sum.has(keys[i])) sum.set(keys[i], [0, 0, 0]);
  }
  for (let i = 0; i < idx.length; i += 3) {
    const [a, b, c] = [idx[i], idx[i + 1], idx[i + 2]];
    const ux = p.getX(b) - p.getX(a), uy = p.getY(b) - p.getY(a), uz = p.getZ(b) - p.getZ(a);
    const vx = p.getX(c) - p.getX(a), vy = p.getY(c) - p.getY(a), vz = p.getZ(c) - p.getZ(a);
    const n = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
    for (const v of [a, b, c]) { const s = sum.get(keys[v]); s[0] += n[0]; s[1] += n[1]; s[2] += n[2]; }
  }
  const out = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    const s = sum.get(keys[i]);
    const l = Math.hypot(...s) || 1;
    out[i * 3] = s[0] / l; out[i * 3 + 1] = s[1] / l; out[i * 3 + 2] = s[2] / l;
  }
  g.setAttribute('normal', new THREE.BufferAttribute(out, 3));
  return g;
}

export function merge(list) {
  return list.length ? mergeGeometries(list, false) : null;
}

// Cheap baked ambient occlusion: colours fade darker towards the floor, so furniture sits on it.
export function bakeAO(geo, height = 46, dark = 0.72) {
  if (!geo) return geo;
  const pos = geo.attributes.position, col = geo.attributes.color;
  for (let i = 0; i < pos.count; i++) {
    const t = Math.min(1, Math.max(0, pos.getY(i) / height));
    const k = dark + (1 - dark) * t * t * (3 - 2 * t);
    col.setXYZ(i, col.getX(i) * k, col.getY(i) * k, col.getZ(i) * k);
  }
  return geo;
}

export function seeded(seed) {
  let s = (Math.abs(seed) % 2147483646) + 1;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

// The one lit material: vertex colour with gloss in the alpha. `rim` adds a thin sky-coloured edge light, used on
// characters so that they separate from a busy office without outlines or extra lights.
export function makeBodyMaterial({ rim = 0 } = {}) {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7, metalness: 0 });
  m.onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <color_fragment>', 'diffuseColor.rgb *= vColor.rgb;')
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix( 0.95, 0.2, vColor.a );');
    if (rim) {
      sh.fragmentShader = sh.fragmentShader.replace('#include <opaque_fragment>',
        'float rimK = 1.0 - saturate( dot( normal, normalize( vViewPosition ) ) );\n' +
        'outgoingLight += vec3( 0.75, 0.88, 1.0 ) * ( rimK * rimK * rimK * ' + rim.toFixed(3) + ' );\n#include <opaque_fragment>');
    }
  };
  m.customProgramCacheKey = () => 'body' + rim;
  return m;
}
