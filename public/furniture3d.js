// Everything breakable in the office, modelled in code: the whole object, the battered version shown once it has lost
// half its health, the wreck it leaves and the chunks that fly off when it breaks. Origin = centre of the footprint at
// floor level, front = +z. Screens and laptops are lifted onto their desk by `lift`.

import * as THREE from 'three';
import {
  box, sbox, plate, cyl, sph, ell, pill, turned, pillow, leaf, paint, place, shade, mix, merge, bakeAO, seeded, MATTE, SATIN, GLOSS,
} from './geometry3d.js';
import { SCREEN, SERVER_FRONT, screenQuad, screenPart, lit } from './screens3d.js';

export const DESK_TOP = 62; // height of the desk and table tops; screens and laptops are lifted by it
export const lift = (type) => (type === 'monitor' || type === 'laptop' ? DESK_TOP : 0);
export const PICK = { // invisible pick box, bigger than the model so small things are easy to click: [w, h, d]
  laptop: [56, 40, 40], monitor: [56, 66, 36], chair: [44, 66, 44], printer: [72, 50, 56],
  cooler: [48, 118, 48], coffee: [60, 82, 50], server: [68, 170, 58], plant: [44, 96, 44],
  desk: [170, 80, 120], tv: [100, 118, 36], toilet: [50, 70, 64], sink: [54, 64, 44], safe: [64, 72, 60],
  bookcase: [100, 186, 50], lamp: [40, 205, 40], trash: [40, 62, 40], coatrack: [46, 150, 46], fridge: [64, 82, 48],
  speaker: [34, 106, 34], sofa: [260, 90, 115], table: [200, 90, 112], conference: [580, 90, 112],
};
export const ELECTRONIC = new Set(['laptop', 'monitor', 'printer', 'server', 'coffee', 'tv', 'fridge', 'speaker']);

// ------------------------------------------------------------- palette ----
const OAK = '#d8b184';
const OAK_DARK = '#a97c50';
const WALNUT = '#7a4b32';
const INK = '#3b4453'; // the dark metal and plastic of every machine and frame
const STEEL = '#aab4c0';
const PAPER = '#fbf8f0';
const WHITE = '#f1f0ec';
const CORAL = '#ff6b4e';

// Colours of the soft furnishings per part of the office; the scene picks one from the room an object stands in.
export const LOOKS = {
  west: { seat: '#2f8f8a', panel: '#4fa39b' },
  east: { seat: '#e0a02f', panel: '#e6b557' },
  meet: { seat: '#46689b', panel: '#46689b' },
  hall: { seat: '#3f7fc4', panel: '#3f7fc4' },
  lobby: { seat: '#e58a5c', panel: '#e58a5c' },
  cafe: { seat: '#f0b73a', panel: '#f0b73a' },
  director: { seat: '#7d2f38', panel: '#7d2f38' },
  lounge: { seat: '#d99a2b', panel: '#3f8f6d' },
};

const RUBBLE = {
  laptop: ['#9aa3b2', '#1c2330', '#4aa8ff'],
  monitor: ['#2c333f', '#4aa8ff', '#c7cdd8'],
  chair: ['#46536a', '#222c3d', '#f3dcae'],
  printer: ['#e9e7e1', '#9aa3b2', '#ffffff', '#ff6b4e'],
  cooler: ['#5ab4ff', '#dfe6ee', '#a6d8ff'],
  coffee: ['#3a2f2a', '#ffffff', '#c0392b'],
  server: ['#232a36', '#37e07a', '#4b566a'],
  plant: ['#e8e2d6', '#3e9b55', '#5c3b26'],
  desk: ['#d8b184', '#f1f0ec', '#a97c50'],
  tv: ['#2c333f', '#4aa8ff', '#aab4c0'],
  toilet: ['#ffffff', '#dfe6ee', '#c4d0dc'],
  sink: ['#ffffff', '#dfe6ee', '#c4d0dc'],
  safe: ['#4b5b72', '#2c333f', '#f2c744'],
  bookcase: ['#d8b184', '#a97c50', '#46689b', '#ff6b4e'],
  lamp: ['#f6e6b4', '#2c333f', '#e6b557'],
  trash: ['#8fa3a8', '#fbf8f0', '#c7d3d6'],
  coatrack: ['#a97c50', '#7a4b32'],
  fridge: ['#a9d5cf', '#ffffff', '#6aa8a2'],
  speaker: ['#a97c50', '#2c333f', '#5f7377'],
  sofa: ['#d99a2b', '#fff3d6', '#a97c50'],
  table: ['#f1f0ec', '#a97c50', '#f0b73a'],
  conference: ['#a97c50', '#7a4b32', '#fbf8f0'],
};
export const rubble = (type) => RUBBLE[type] || ['#888888'];

// a straight rod between two points
function rod(a, b, r, hex, seg = 7, gl = SATIN) {
  const A = new THREE.Vector3(...a), d = new THREE.Vector3(...b).sub(A), len = d.length();
  const g = paint(new THREE.CylinderGeometry(r, r, len, seg), hex, gl);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()));
  return g.translate((A.x * 2 + d.x * len) / 2, (A.y * 2 + d.y * len) / 2, (A.z * 2 + d.z * len) / 2);
}
const mug = (x, y, z, hex, coffee = true) => [
  turned([[0, 0], [4.6, 0], [5, 1], [5, 10], [4.2, 10], [4.2, 8.6], [0, 8.6]], hex, x, y, z, 10, GLOSS),
  ...(coffee ? [cyl(4.2, 4.2, 0.4, '#4b2e1d', x, y + 8.9, z, 10, 0, 0, 0, GLOSS)] : []),
  place(paint(new THREE.TorusGeometry(2.8, 0.9, 5, 8, Math.PI), hex, GLOSS), x + 4.8, y + 5.2, z, 0, 0, -Math.PI / 2),
];
const paperStack = (x, y, z, n, rnd) => Array.from({ length: n }, (_, i) =>
  sbox(24, 1.5, 32, i % 3 === 1 ? '#efe6d2' : PAPER, x + (rnd() - 0.5) * 3, y + 0.8 + i * 1.5, z + (rnd() - 0.5) * 3, 0, (rnd() - 0.5) * 0.3, 0, MATTE));

// ------------------------------------------------------------- the models ----
const MODELS = {
  chair(o, L) {
    if (o.look === 'cafe') { // a moulded shell on wooden legs
      const legs = [-1, 1].flatMap((sx) => [-1, 1].map((sz) => rod([sx * 9, 28, sz * 8], [sx * 15, 0, sz * 14], 1.6, OAK, 6)));
      return { body: [...legs, box(20, 2.4, 18, OAK_DARK, 0, 27, 0), pillow(37, 7, 35, L.seat, 0, 31, 1, 0.04, 0, 0, 0.6, SATIN),
        pillow(36, 32, 6, L.seat, 0, 49, -16, -0.2, 0, 0, 0.6, SATIN), pillow(27, 3.6, 25, shade(L.seat, 0.82), 0, 34, 2, 0.04)] };
    }
    const boss = o.look === 'director';
    const seat = L.seat, dark = shade(seat, 0.72);
    const body = [];
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2;
      const s = Math.sin(a), c = Math.cos(a);
      body.push(sbox(4, 2.6, 17, boss ? '#c9a24e' : INK, s * 9, 6.6, c * 9, 0.16, a, 0, GLOSS));
      body.push(cyl(3, 3, 3.4, '#1b212c', s * 17, 3, c * 17, 7, 0, 0, Math.PI / 2));
    }
    body.push(cyl(2.4, 3.4, 17, STEEL, 0, 15, 0, 8, 0, 0, 0, GLOSS));
    body.push(box(22, 3.6, 20, INK, 0, 24.5, 0));
    body.push(pillow(39, 9.5, 37, seat, 0, 30.5, 2, 0.03));
    if (boss) { // tall buttoned leather
      body.push(pillow(38, 54, 11, seat, 0, 62, -17, -0.12, 0, 0, 0.4, SATIN), pillow(26, 11, 6, dark, 0, 82, -13.5, -0.12, 0, 0, 0.5, SATIN));
      for (const y of [52, 64]) for (const x of [-9, 0, 9]) body.push(sph(1.2, '#c9a24e', x, y, -11 - (y - 52) * 0.12, 1, 1, 1, GLOSS));
    } else {
      body.push(sbox(5, 24, 3, INK, 0, 38, -18.5, -0.12));
      body.push(pillow(37, 36, 6.5, seat, 0, 57, -17.5, -0.14));
      body.push(pillow(29, 8, 5, dark, 0, 46, -14.6, -0.06));
      body.push(pillow(22, 9, 5.5, dark, 0, 77, -20, -0.14));
    }
    for (const sx of [-1, 1]) {
      body.push(sbox(2.6, 13, 4, INK, sx * 20, 33, -2), box(5, 3, 19, boss ? '#c9a24e' : INK, sx * 20, 40, 0));
    }
    return { body };
  },

  desk(o, L) {
    const DT = DESK_TOP;
    if (!o.itDesk) return directorDesk();
    const rnd = seeded(31 + (o.variant || 0) * 17);
    const body = [
      box(158, 5, 114, WHITE, 0, DT - 2.5, 0, 0, 0, 0, SATIN),
      sbox(156, 1.2, 1, OAK, 0, DT - 2.6, 56.8), // the plywood edge under the laminate
      sbox(150, 3, 5, INK, 0, DT - 7, 44), sbox(150, 3, 5, INK, 0, DT - 7, -44),
      box(38, 40, 60, mix(L.panel, WHITE, 0.72), 54, 26, -8), // drawers on castors
      sbox(35, 0.8, 0.6, INK, 54, 32, 22.3), sbox(35, 0.8, 0.6, INK, 54, 19, 22.3),
      sbox(12, 1.6, 1.2, STEEL, 54, 38, 22.8), sbox(12, 1.6, 1.2, STEEL, 54, 26, 22.8),
      // the fabric divider behind the screens, half of the pair's thickness
      box(154, 27, 2.6, L.panel, 0, DT + 12, -55, 0, 0, 0, MATTE), sbox(154, 1.4, 3, INK, 0, DT + 26, -55),
      // the pole both monitor arms hang on
      box(12, 4, 14, INK, 0, DT + 1.5, -27), cyl(2.2, 2.2, 34, STEEL, 0, DT + 18, -27, 8, 0, 0, 0, GLOSS), cyl(4, 4, 5, INK, 0, DT + 30, -27, 8),
      // mat, keyboard and mouse
      sbox(74, 0.6, 28, shade(L.panel, 0.62), -26, DT + 0.3, 27, 0, 0, 0, MATTE),
      box(38, 2, 13, '#e4e2dc', -36, DT + 1.5, 27), sbox(35.5, 0.5, 10.4, '#4a5362', -36, DT + 2.6, 27),
      sbox(3, 0.6, 2.4, CORAL, -52, DT + 2.8, 23.2), ell(3, 1.9, 4.6, WHITE, 0, DT + 1.4, 27, 0, 0, 0, GLOSS),
    ];
    for (const sx of [-1, 1]) { // sled legs
      body.push(sbox(4.5, DT - 8, 4.5, INK, sx * 74, (DT - 5) / 2, 44), sbox(4.5, DT - 8, 4.5, INK, sx * 74, (DT - 5) / 2, -44), sbox(4.5, 3, 100, INK, sx * 74, 1.6, 0));
    }
    // sticky notes on the divider
    const note = (x, y, c, a) => body.push(sbox(7, 7, 0.4, c, x, DT + y, -53.4, 0, 0, a, MATTE));
    note(-66, 16, '#ffd84d', 0.08); note(-57, 13, '#ff8fa3', -0.1);
    if (o.variant === 1) { // the deadline desk
      body.push(...paperStack(-65, DT, -22, 9, rnd), ...paperStack(66, DT, -30, 5, rnd));
      body.push(...mug(-70, DT, 14, CORAL), ...mug(62, DT, -4, '#46689b'));
      body.push(sph(4, PAPER, 26, DT + 3, 46, 1.1, 0.8, 1, MATTE), sph(3.4, PAPER, -8, DT + 2.6, 48, 1, 0.8, 1.2, MATTE));
      note(48, 14, '#8fe0b0', 0.12); note(58, 17, '#ffd84d', -0.06); note(38, 12, '#ffd84d', 0.05);
    } else if (o.variant === 2) { // the long-build desk: rubber duck, cans and snacks
      body.push(ell(5.4, 4.6, 7, '#ffd23a', -66, DT + 4.4, -16, 0, 0.5, 0, GLOSS), sph(4.2, '#ffd23a', -64.4, DT + 11, -12.6, 1, 1, 1, GLOSS), ell(2.4, 1, 2.2, '#ff8a2a', -63, DT + 10.4, -8.6, 0, 0.5, 0, GLOSS));
      for (const [x, z, c] of [[62, -28, '#4cc3e6'], [70, -24, '#ff6b4e'], [65, -18, '#4cc3e6']]) body.push(cyl(3.2, 3.2, 12, c, x, DT + 6, z, 9, 0, 0, 0, GLOSS), cyl(2.7, 2.7, 0.5, STEEL, x, DT + 12.2, z, 9, 0, 0, 0, GLOSS));
      body.push(pillow(17, 23, 7, '#e5483a', -68, DT + 10, 8, -0.24, 0.5, 0, 0.55, GLOSS), sbox(9, 6, 0.4, '#ffd84d', -66.2, DT + 11, 11.4, -0.24, 0.5, 0));
      body.push(...mug(24, DT, 44, '#5f9a6f'));
    } else { // the tidy desk
      body.push(...mug(-68, DT, 12, L.panel), box(19, 3, 25, '#46689b', -64, DT + 1.5, -20, 0, 0.14), box(17, 2.4, 23, CORAL, -64, DT + 4.2, -20, 0, -0.1));
      body.push(turned([[0, 0], [5.5, 0], [7, 8], [6, 8], [5.4, 6.6], [0, 6.6]], '#ffffff', 64, DT, -30, 10, GLOSS));
      for (let i = 0; i < 6; i++) body.push(leaf(9, 4.4, i % 2 ? '#58b36f' : '#3f9a5a', 64, DT + 6, -30, i * 1.05, 1.1, 1));
      body.push(cyl(3.6, 3.6, 9, INK, 70, DT + 4.5, -10, 8), rod([70, DT + 7, -10], [72, DT + 15, -11], 0.7, CORAL, 5), rod([69, DT + 7, -10], [67, DT + 15, -8], 0.7, '#3f7fc4', 5));
    }
    return { body };
  },

  monitor(o) {
    const body = [];
    if (o.arm) {
      const s = o.armSide || 1;
      body.push(rod([-30 * s, 30, -22], [-14 * s, 30, -12], 2.4, STEEL, 6, GLOSS), rod([-14 * s, 30, -12], [0, 39, -3], 2.4, STEEL, 6, GLOSS));
      body.push(cyl(3.4, 3.4, 7, INK, -14 * s, 30, -12, 8), sbox(13, 13, 2.4, INK, 0, 39, -3));
    } else body.push(cyl(11, 12.5, 2.4, INK, 0, 1.2, 0, 14), box(6, 20, 3.4, INK, 0, 13, -2.4));
    body.push(box(47, 32, 3, INK, 0, 39, 0, 0, 0, 0, SATIN), box(36, 20, 3, shade(INK, 1.25), 0, 39, -2.2));
    body.push(cyl(3, 3, 0.4, '#eef1f5', 0, 41, -3.9, 10, Math.PI / 2)); // maker's badge on the back
    return { body, glow: [screenQuad(44.4, 28.4, 0, 39.6, 1.7)] };
  },

  laptop() {
    const SILVER = '#c3c9d1';
    return {
      body: [
        box(46, 2.4, 30, SILVER, 0, 1.3, 0, 0, 0, 0, GLOSS), sbox(39, 0.3, 13, INK, 0, 2.6, -4), sbox(14, 0.3, 8, '#aab1bc', 0, 2.6, 9, 0, 0, 0, GLOSS),
        box(46, 29, 1.8, SILVER, 0, 16, -13.4, -0.22, 0, 0, GLOSS),
        sbox(7, 7, 0.3, CORAL, -12, 19, -15.2, -0.22, 0, 0.3), sbox(9, 5, 0.3, '#ffd84d', 11, 12, -13.6, -0.22, 0, -0.2), cyl(3.4, 3.4, 0.3, '#5ec7b8', 6, 22, -15.9, 8, Math.PI / 2 - 0.22),
      ],
      glow: [screenQuad(43, 26, 0, 16.2, -12.2, -0.22)],
    };
  },

  tv(o) {
    const w = o.largeScreen || 1, h = o.largeScreen ? o.largeScreen * 0.9 : 1;
    const cy = 46 + 28 * h; // the bottom edge stays at the top of the stand
    const sx = 30 * Math.min(2.2, w);
    return {
      body: [
        box(92 * w, 56 * h, 4, INK, 0, cy, 0, 0, 0, 0, GLOSS), box(60 * w, 34 * h, 5, shade(INK, 1.3), 0, cy, -3),
        sbox(4.5, cy, 4, STEEL, -sx * 0.5, cy / 2, -5, 0, 0, 0, GLOSS), sbox(4.5, cy, 4, STEEL, sx * 0.5, cy / 2, -5, 0, 0, 0, GLOSS),
        box(sx + 18, 3, 11, OAK, 0, 26, 1), sbox(5, 4, 28, INK, -sx * 0.5, 4, -1), sbox(5, 4, 28, INK, sx * 0.5, 4, -1),
        cyl(2.6, 2.6, 3, '#1b212c', -sx * 0.5, 2.6, 11, 7, 0, 0, Math.PI / 2), cyl(2.6, 2.6, 3, '#1b212c', sx * 0.5, 2.6, 11, 7, 0, 0, Math.PI / 2),
      ],
      glow: [screenQuad(92 * w - 4, 56 * h - 4, 0, cy, 2.3)],
      pick: o.largeScreen ? [92 * w + 8, 46 + 56 * h + 8, 36] : null,
    };
  },

  printer() {
    return {
      body: [
        box(62, 20, 46, '#e9e7e1', 0, 10, 0), box(56, 12, 43, INK, 0, 25, -1), box(64, 9, 47, WHITE, 0, 35, 0),
        box(56, 4, 34, '#d3d6da', 0, 41.4, -4), box(44, 17, 2, '#cfd8e2', 0, 49, -17, -0.5), sbox(34, 20, 0.6, PAPER, 0, 53, -17.6, -0.5),
        sbox(40, 1.6, 20, '#d3d6da', 0, 15, 30), sbox(30, 0.5, 21, PAPER, 0, 16.4, 30, -0.05, 0.06), // a page just printed
        sbox(20, 0.2, 1.2, '#8792a3', 0, 16.9, 26, -0.05, 0.06), sbox(23, 0.2, 1.2, '#8792a3', 0, 16.8, 30, -0.05, 0.06), sbox(14, 0.2, 1.2, CORAL, -4, 16.7, 34, -0.05, 0.06),
        box(21, 11, 3, INK, -19, 37, 24, -0.5), sbox(40, 0.8, 0.8, '#b9bec6', 0, 7, 23.2), sbox(14, 1.8, 1, '#8792a3', 0, 11, 23.4),
        sbox(22, 6, 0.4, '#ffd84d', 17, 8, 23.6, 0, 0, 0.05), // the "do not hit" note
        sbox(17, 0.8, 0.3, INK, 17, 9, 23.9, 0, 0, 0.05), sbox(12, 0.8, 0.3, INK, 16, 6.8, 23.9, 0, 0, 0.05),
      ],
      glow: [lit(sbox(16, 7, 0.6, '#ff6b4e', -19, 38, 25.8, -0.5)), lit(sbox(3, 3, 1, '#ffd84d', 24, 36, 23.8))],
    };
  },

  cooler() {
    const BLUE = '#57b2f2';
    return {
      body: [
        box(36, 62, 34, WHITE, 0, 31, 0), box(37, 5, 35, '#cfd8e2', 0, 60, 0), box(25, 22, 2, INK, 0, 43, 16.8),
        sbox(24, 2, 11, STEEL, 0, 32, 20), box(5, 6, 6, CORAL, -6, 50, 19), box(5, 6, 6, '#3f97e0', 6, 50, 19), sbox(28, 1, 0.8, '#cfd8e2', 0, 24, 17.2),
        cyl(3, 2.3, 7, '#ffffff', 6, 36.5, 20, 9), cyl(3.4, 3.4, 26, '#e8eef4', 20.5, 45, 6, 9),
        turned([[0, 0], [5.5, 0], [5.5, 4], [13.6, 10], [14, 14], [13.2, 18], [14, 22], [13.2, 27], [14, 31], [13.2, 35], [12, 39], [0, 40]], BLUE, 0, 62, 0, 14, 0.95),
        turned([[0, 0], [12.6, 0], [12.6, 1], [0, 1]], '#bfe4ff', 0, 93, 0, 14, 0.95),
      ],
      glow: [lit(sbox(2.4, 2.4, 1, '#37e07a', -12, 57, 17.4))],
    };
  },

  coffee() {
    return {
      body: [
        box(54, 30, 42, OAK, 0, 15, 0), sbox(24, 24, 0.8, OAK_DARK, -13, 15, 21.2), sbox(24, 24, 0.8, OAK_DARK, 13, 15, 21.2), sph(1.4, INK, -3, 17, 22), sph(1.4, INK, 3, 17, 22),
        box(46, 6, 34, INK, 0, 33, 0), box(46, 34, 17, '#c8443a', 0, 50, -8, 0, 0, 0, GLOSS), box(46, 13, 34, '#c8443a', 0, 62, 0, 0, 0, 0, GLOSS),
        sbox(40, 7, 0.8, '#efe9df', 0, 62, 17.2), sbox(38, 1.4, 20, STEEL, 0, 37, 7, 0, 0, 0, GLOSS),
        cyl(5, 5, 5, STEEL, 0, 53, 7, 10, 0, 0, 0, GLOSS), cyl(1.6, 1.6, 15, INK, 0, 52, 18, 6, Math.PI / 2),
        ...mug(0, 37.6, 8, '#ffffff'), cyl(9, 7, 12, '#d9eef7', -10, 75, -6, 10, 0, 0, 0, 0.95), cyl(8, 6.6, 8, '#4b2e1d', -10, 73, -6, 10), cyl(9.5, 9.5, 2, INK, -10, 82, -6, 10),
        ...mug(12, 69, 6, '#f0b73a', false), ...mug(12, 69, -8, '#5ec7b8', false),
      ],
      glow: [lit(sbox(3, 3, 0.8, '#37e07a', 14, 62, 17.8)), lit(sbox(12, 4, 0.8, '#7fd0ff', -8, 62, 17.8))],
    };
  },

  server() {
    const RACK = '#38445a';
    const body = [
      box(60, 138, 50, RACK, 0, 71, 0, 0, 0, 0, SATIN), box(64, 5, 54, shade(RACK, 0.7), 0, 142, 0), sbox(58, 4, 48, '#161b25', 0, 2, 0),
      sbox(3, 132, 2, STEEL, -28, 70, 25.6, 0, 0, 0, GLOSS), sbox(3, 132, 2, STEEL, 28, 70, 25.6, 0, 0, 0, GLOSS),
      sbox(0.8, 100, 34, '#1f2735', 30.4, 74, 0), sbox(0.8, 100, 34, '#1f2735', -30.4, 74, 0),
    ];
    for (const x of [-15, 15]) body.push(cyl(10, 10, 2, '#1f2735', x, 145, 0, 14), cyl(3, 3, 2.6, STEEL, x, 145.4, 0, 8), sbox(18, 0.8, 2, STEEL, x, 146.2, 0, 0, 0.5), sbox(18, 0.8, 2, STEEL, x, 146.2, 0, 0, 2.1)); // roof fans
    body.push(sbox(14, 10, 0.5, '#ffd84d', 14, 118, 26.8, 0, 0, -0.08), sbox(9, 1, 0.3, INK, 14, 119, 27.2, 0, 0, -0.08), sbox(7, 1, 0.3, INK, 13, 116.6, 27.2, 0, 0, -0.08));
    return { body, glow: [screenPart(52, 130, SERVER_FRONT, 0, 70, 25.8)] };
  },

  plant(o) {
    const pot = ['#f6f1e6', '#e58c6a', '#4fa39b'][o.variant || 0];
    const body = [turned([[0, 0], [11, 0], [15.5, 24], [16.5, 25], [16.5, 29], [14, 29], [13.4, 26], [0, 26]], pot, 0, 0, 0, 12, SATIN), cyl(13.4, 13.4, 1, '#4a3122', 0, 26.6, 0, 12)];
    if (o.variant === 1) { // snake plant: stiff upright blades
      for (let i = 0; i < 9; i++) {
        const a = i * 2.4, r = 2 + (i % 3) * 3, h = 36 + ((i * 7) % 5) * 6;
        const b = paint(new THREE.ConeGeometry(4.2, h, 4), i % 2 ? '#4f9a5c' : '#2f7a4d', SATIN);
        b.scale(1, 1, 0.35);
        body.push(place(b, Math.cos(a) * r, 26 + h / 2, Math.sin(a) * r, Math.sin(a) * 0.16, a, -Math.cos(a) * 0.16));
      }
    } else { // a rubber plant or palm: arching leaves in tiers around a stem
      body.push(cyl(1.4, 2.2, 34, '#7a5a3c', 0, 43, 0, 6));
      const tiers = [[34, 26, 7, 0.5], [46, 25, 6, 0.8], [56, 21, 5, 1.1]];
      tiers.forEach(([y, len, n, up], t) => {
        for (let i = 0; i < n; i++) body.push(leaf(len, 11 - t, ['#2f8a50', '#43a362', '#66bd74'][(i + t) % 3], 0, y, 0, (i / n) * Math.PI * 2 + t * 0.6, up, 1.5));
      });
    }
    return { body };
  },

  toilet() {
    return {
      body: [
        turned([[0, 0], [11, 0], [10, 3], [8.5, 9], [12, 18], [15, 22], [0, 22]], '#fdfdfc', 0, 0, 5, 14, GLOSS).scale(1, 1, 1.2),
        ell(16.5, 3.6, 21, '#ffffff', 0, 24, 6, 0, 0, 0, GLOSS), ell(10.5, 1.4, 14, '#9fd3ef', 0, 27, 8, 0, 0, 0, 0.95),
        pillow(32, 36, 3.4, '#ffffff', 0, 44, -9, -0.12, 0, 0, 0.6, GLOSS),
        box(33, 30, 13, '#fdfdfc', 0, 38, -19, 0, 0, 0, GLOSS), box(35, 4, 15, '#eef3f6', 0, 54, -19, 0, 0, 0, GLOSS), cyl(3, 3, 1.4, STEEL, 0, 56.6, -19, 10, 0, 0, 0, GLOSS),
        cyl(5, 5, 9, PAPER, 21, 32, -10, 10, 0, 0, Math.PI / 2, MATTE), sbox(8.6, 11, 0.4, PAPER, 21, 26, -5, 0, 0, 0, MATTE),
      ],
    };
  },

  sink() {
    return {
      body: [
        turned([[0, 0], [8, 0], [6, 6], [5.5, 34], [9, 42], [0, 42]], '#fdfdfc', 0, 0, -2, 12, GLOSS), box(48, 12, 36, '#ffffff', 0, 50, 0, 0, 0, 0, GLOSS),
        ell(18, 1.6, 12, '#bfe0f0', 0, 56, 2, 0, 0, 0, 0.95), rod([0, 55, -13], [0, 67, -13], 1.6, STEEL, 7, GLOSS), rod([0, 67, -14], [0, 66, -3], 1.6, STEEL, 7, GLOSS),
        sph(2, CORAL, -7, 58, -13, 1, 1, 1, GLOSS), sph(2, '#3f97e0', 7, 58, -13, 1, 1, 1, GLOSS), cyl(3, 3, 9, '#5ec7b8', 18, 60, -10, 8, 0, 0, 0, GLOSS),
      ],
    };
  },

  safe() {
    const S = '#4b6079';
    const body = [box(54, 60, 50, S, 0, 32, 0, 0, 0, 0, SATIN), box(46, 51, 3, shade(S, 1.22), 0, 32, 25.4, 0, 0, 0, SATIN), sbox(50, 3, 44, INK, 0, 1.5, 0)];
    for (const y of [18, 46]) body.push(cyl(2.4, 2.4, 9, STEEL, -25, y, 26, 8, 0, 0, 0, GLOSS));
    body.push(cyl(9, 9, 2.4, STEEL, 2, 32, 28, 16, Math.PI / 2, 0, 0, GLOSS), cyl(3, 3, 5, '#f2c744', 2, 32, 30, 10, Math.PI / 2, 0, 0, GLOSS));
    for (let i = 0; i < 3; i++) body.push(sbox(24, 2.2, 2, '#f2c744', 2, 32, 31, 0, 0, (i / 3) * Math.PI, GLOSS));
    return { body, glow: [lit(sbox(10, 4, 0.8, '#37e07a', -12, 50, 27.4))] };
  },

  bookcase() {
    const body = [box(5, 170, 38, OAK, -42.5, 86, 0), box(5, 170, 38, OAK, 42.5, 86, 0), box(90, 5, 40, OAK, 0, 172, 0), box(86, 8, 36, OAK_DARK, 0, 5, 0), sbox(84, 162, 2, OAK_DARK, 0, 88, -17)];
    const rnd = seeded(7);
    const BOOK = ['#d8574a', '#46689b', '#e6b557', '#4fa37b', '#7f6bb3', '#e58c9f', '#f1f0ec', '#2f8f8a'];
    for (const y of [36, 70, 104, 138]) {
      body.push(box(82, 3, 34, OAK, 0, y, 0));
      let x = -37;
      const gap = Math.floor(rnd() * 3);
      while (x < 32) {
        const bw = 4.5 + rnd() * 4.5, bh = 17 + rnd() * 9;
        body.push(sbox(bw, bh, 22, BOOK[Math.floor(rnd() * BOOK.length)], x + bw / 2, y + 1.6 + bh / 2, -2, 0, 0, rnd() < 0.12 ? -0.2 : 0));
        x += bw + 0.6 + (rnd() < 0.14 * gap ? 11 : 0);
      }
    }
    body.push(turned([[0, 0], [5, 0], [5, 3], [1.4, 4], [1.4, 8], [6, 12], [7, 20], [6, 20], [0, 13]], '#f2c744', 24, 174.5, 2, 10, GLOSS));
    body.push(box(26, 15, 22, '#c79a68', -22, 182, 0, 0, 0.12), sbox(4, 15.2, 22.4, '#e8d3a9', -22, 182, 0, 0, 0.12));
    return { body };
  },

  lamp() {
    return {
      body: [
        cyl(14, 15, 3, INK, 0, 1.5, 0, 16), ...[0, 1, 2].map((i) => rod([Math.sin(i * 2.094) * 13, 2, Math.cos(i * 2.094) * 13], [0, 70, 0], 1.7, OAK, 6)),
        rod([0, 68, 0], [0, 160, 0], 1.4, INK, 6), turned([[11, 28], [19, 0], [18.4, 0], [10.5, 27.4]], '#fbe8b8', 0, 154, 0, 16, MATTE), cyl(11, 11, 0.8, '#e6cf96', 0, 182, 0, 14),
      ],
      glow: [lit(turned([[10.8, 27.8], [18.7, 0.4], [0, 1.4]], '#ffe6a3', 0, 154, 0, 16))],
    };
  },

  trash() {
    return {
      body: [
        turned([[0, 0], [10.5, 0], [13.4, 42], [14.4, 42], [14.4, 45], [12.6, 45], [12.2, 38], [0, 38]], '#7d96a0', 0, 0, 0, 12, SATIN),
        sph(5, PAPER, 3, 41, 2, 1, 0.8, 1, MATTE), sph(4.4, '#ffe9a8', -5, 41, -3, 1, 0.8, 1, MATTE), sph(3.6, PAPER, -3, 43, 6, 1, 0.8, 1, MATTE),
        cyl(3, 2.4, 9, '#ffffff', 5, 44, -5, 8, 0.4, 0, -0.3), cyl(3.3, 3.3, 1, CORAL, 6.3, 48, -3.4, 8, 0.4, 0, -0.3),
      ],
    };
  },

  coatrack() {
    const body = [...[0, 1, 2, 3].map((i) => rod([Math.sin(i * 1.571) * 17, 1.6, Math.cos(i * 1.571) * 17], [0, 16, 0], 2, WALNUT, 6)), rod([0, 10, 0], [0, 142, 0], 2.4, WALNUT, 8)];
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      body.push(rod([0, 126, 0], [Math.sin(a) * 14, 138, Math.cos(a) * 14], 1.5, WALNUT, 6), sph(2.4, OAK, Math.sin(a) * 14, 138, Math.cos(a) * 14));
    }
    body.push(pillow(24, 52, 13, '#5b6b86', 13, 106, 4, 0, 0.3, 0.06, 0.65), pillow(8, 38, 6, '#c8443a', -13, 114, 4, 0, 0, -0.05, 0.6), ell(12, 3, 12, '#c9a86c', -8, 141, -8, 0.2), ell(7, 6, 7, '#c9a86c', -8, 144, -8, 0.2)); // coat, scarf, hat
    return { body };
  },

  fridge() {
    const F = '#8ccdc4';
    return {
      body: [
        box(56, 78, 40, F, 0, 41, 0, 0, 0, 0, GLOSS), sbox(53, 1.4, 1, shade(F, 0.6), 0, 55, 20), box(3, 15, 4, STEEL, 21, 67, 21.5, 0, 0, 0, GLOSS), box(3, 22, 4, STEEL, 21, 38, 21.5, 0, 0, 0, GLOSS),
        sbox(50, 3, 34, INK, 0, 1.5, 0), sbox(10, 10, 0.5, '#ffd84d', -14, 67, 20.6, 0, 0, 0.1), sbox(9, 12, 0.5, PAPER, -3, 66, 20.6, 0, 0, -0.06), sph(1.4, CORAL, -14, 72, 21), sph(1.4, '#3f7fc4', -3, 72, 21),
        sbox(12, 9, 0.5, '#ff8fa3', -11, 42, 20.6, 0, 0, -0.08), sph(1.4, INK, -11, 46, 21), sbox(18, 5, 0.5, PAPER, -10, 28, 20.6, 0, 0, 0.04), sbox(14, 1, 0.3, CORAL, -10, 28, 21, 0, 0, 0.04),
        box(26, 16, 20, WHITE, -8, 88, -2), sbox(15, 10, 0.6, INK, -11, 88, 8.2), sbox(5, 10, 0.6, '#cfd8e2', 1.4, 88, 8.2), // microwave
      ],
      glow: [lit(sbox(3.4, 1.8, 0.4, '#37e07a', 1.4, 91, 8.7))],
    };
  },

  speaker() {
    const cone = (r, y) => [cyl(r, r, 1.6, '#1f2530', 0, y, 11.8, 14, Math.PI / 2), cyl(r * 0.8, r * 0.35, 2, '#5d6878', 0, y, 12, 14, Math.PI / 2), sph(r * 0.3, '#aab4c0', 0, y, 12.6, 1, 1, 0.5, GLOSS)];
    return { body: [box(25, 98, 22, OAK_DARK, 0, 51, 0), sbox(21, 90, 1, INK, 0, 51, 11.2), ...cone(8.6, 28), ...cone(8.6, 50), ...cone(5, 72), cyl(2, 2, 1.6, '#f2c744', 0, 86, 12, 8, Math.PI / 2, 0, 0, GLOSS), sbox(20, 3, 18, INK, 0, 1.5, 0)] };
  },

  table(o, L, t) {
    const DT = DESK_TOP, w = t.w, h = t.h;
    const body = [box(w, 5, h, WHITE, 0, DT - 2.5, 0, 0, 0, 0, GLOSS), sbox(w - 2, 1.4, h - 1, OAK, 0, DT - 5.2, 0)];
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) body.push(rod([sx * (w / 2 - 22), DT - 6, sz * (h / 2 - 18)], [sx * (w / 2 - 12), 0, sz * (h / 2 - 10)], 2.8, OAK, 7));
    // lunch: a bento, a bowl of noodles with chopsticks, bananas and napkins
    body.push(box(24, 5, 17, '#c8443a', -46, DT + 2.5, 14, 0, 0.2), sbox(10, 1, 14, '#fff7e6', -51, DT + 5.2, 15, 0, 0.2), sbox(9, 1, 6, '#6cbf5f', -40, DT + 5.2, 9.5, 0, 0.2), sbox(9, 1, 6, '#f0a23a', -39, DT + 5.2, 16.6, 0, 0.2));
    body.push(turned([[0, 0], [5, 0], [10, 7], [9, 7], [0, 5.4]], '#46689b', 40, DT, -14, 12, GLOSS), cyl(8.6, 8.6, 0.6, '#f3c55e', 40, DT + 5.8, -14, 12), rod([33, DT + 8, -18], [52, DT + 8.6, -9], 0.6, WALNUT, 5), rod([33, DT + 8, -15.6], [52, DT + 8.6, -6.6], 0.6, WALNUT, 5));
    for (let i = 0; i < 3; i++) body.push(pill(1.9, 9, '#ffd23a', -4 + i * 3, DT + 2.4, -4 + i, 0, 0.5 + i * 0.25, Math.PI / 2, SATIN));
    body.push(...mug(64, DT, 20, CORAL), ...mug(-72, DT, -22, '#5ec7b8'));
    return { body };
  },

  conference(o, L, t) {
    const DT = DESK_TOP, w = t.w, h = t.h;
    const body = [box(w - 6, 6, h - 6, '#b98556', 0, DT - 3, 0, 0, 0, 0, SATIN), sbox(w - 40, 0.8, 10, INK, 0, DT + 0.2, 0)];
    for (const sx of [-1, 0, 1]) body.push(box(9, DT - 9, h - 36, INK, sx * w * 0.36, (DT - 4) / 2, 0), box(26, 3, h - 22, INK, sx * w * 0.36, 1.8, 0));
    body.push(cyl(12, 13, 3, INK, 0, DT + 2, 0, 14), cyl(9, 9, 0.6, '#4b566a', 0, DT + 3.8, 0, 14), sph(1.3, '#37e07a', 0, DT + 4.4, 6));
    const rnd = seeded(11);
    for (const [x, z, c] of [[-190, -26, '#46689b'], [-80, 24, CORAL], [90, -24, '#4fa39b'], [200, 24, '#e6b557']]) {
      body.push(box(20, 2, 26, c, x, DT + 1.2, z, 0, (rnd() - 0.5) * 0.5), sbox(17, 0.4, 23, PAPER, x + 21, DT + 0.4, z, 0, (rnd() - 0.5) * 0.5, 0, MATTE), rod([x + 14, DT + 1, z - 8], [x + 18, DT + 1, z + 6], 0.7, INK, 5));
    }
    body.push(...mug(-140, DT, 28, '#ffffff'), ...mug(150, DT, -28, '#ffffff'), ...mug(38, DT, 30, '#f0b73a'));
    body.push(turned([[0, 0], [5, 0], [6, 10], [3, 15], [3.6, 18], [0, 18]], '#bfe4ff', -34, DT, -8, 10, 0.95));
    return { body };
  },

  sofa(o, L, t) {
    const w = t.w, h = t.h, S = L.seat, D = shade(S, 0.8);
    const cw = (w - 44) / 3;
    const body = [box(w - 14, 17, h - 14, D, 0, 16, 0, 0, 0, 0, MATTE), pillow(w - 6, 50, 24, D, 0, 41, -h / 2 + 13, -0.06, 0, 0, 0.3)];
    for (const sx of [-1, 1]) body.push(pillow(21, 38, h - 8, D, sx * (w / 2 - 11), 32, 1, 0, 0, 0, 0.34));
    for (const k of [-1, 0, 1]) {
      body.push(pillow(cw + 1, 15, h - 34, S, k * cw, 31, 10, 0, 0, 0, 0.3), pillow(cw - 1, 32, 15, S, k * cw, 52, -h / 2 + 30, -0.24, 0, 0, 0.36));
    }
    body.push(pillow(27, 25, 9, '#3f8f8a', -cw - 14, 50, -6, -0.35, 0.35, 0.25, 0.5), pillow(25, 23, 9, '#fff3d6', cw + 16, 49, -6, -0.35, -0.3, -0.2, 0.5));
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) body.push(cyl(2.6, 1.8, 9, WALNUT, sx * (w / 2 - 18), 4.5, sz * (h / 2 - 14), 7));
    return { body };
  },
};

function directorDesk() {
  const DT = DESK_TOP;
  return {
    body: [
      box(158, 6, 78, WALNUT, 0, DT - 3, 0, 0, 0, 0, GLOSS), box(40, 50, 66, shade(WALNUT, 0.82), -54, 28, 0), box(40, 50, 66, shade(WALNUT, 0.82), 54, 28, 0), box(76, 38, 4, shade(WALNUT, 0.7), 0, 36, -28),
      sbox(150, 2.4, 70, INK, 0, 1.6, 0), ...[-54, 54].flatMap((x) => [18, 34, 48].map((y) => box(14, 2.4, 2.4, '#d5a94c', x, y, 34, 0, 0, 0, GLOSS))),
      sbox(62, 0.7, 30, '#5b2028', 2, DT + 0.4, 19, 0, 0, 0, SATIN), box(34, 6, 5, '#d5a94c', 0, DT + 3, -31, 0.2, 0, 0, GLOSS),
      // a banker's lamp, a globe and the mug nobody dared to correct
      cyl(6.5, 7.5, 2, '#d5a94c', 66, DT + 1, -20, 12, 0, 0, 0, GLOSS), rod([66, DT, -20], [66, DT + 20, -20], 1.2, '#d5a94c', 6, GLOSS), pill(5, 15, '#2f8f5a', 66, DT + 21, -19, 0, 0, Math.PI / 2, GLOSS),
      sph(8, '#4f97c9', -66, DT + 13, -18, 1, 1, 1, GLOSS), cyl(5, 6, 2.4, WALNUT, -66, DT + 1.2, -18, 10), rod([-66, DT + 2, -18], [-66, DT + 6, -18], 1.2, '#d5a94c', 6, GLOSS),
      ...mug(-66, DT, 18, '#ffffff'),
    ],
  };
}

// One model per look. The battered version, the wrecks and the flying chunks are built the first time they are needed:
// most of the office is never touched in a session.
export function buildModel(type, types, opts = {}) {
  const t = types[type] || { w: 40, h: 40 };
  const look = LOOKS[opts.look] || LOOKS.west;
  const make = MODELS[type] || (() => ({ body: [box(30, 30, 30, '#888888', 0, 15, 0)] }));
  const { body, glow = [], pick = null } = make(opts, look, t);
  let worn = null, chunks = null;
  const wrecks = [];
  return {
    body: bakeAO(merge(body)), glow: merge(glow), pick,
    battered: () => (worn = worn || buildBattered(type, body)),
    wreck: (v) => (wrecks[v] = wrecks[v] || buildWreck(type, body, glow, t, v, opts)),
    chunks: () => (chunks = chunks || buildChunks(body)),
  };
}

// Knocked about but standing: parts sit askew, some are scuffed dark, cracks run over the largest faces.
function buildBattered(type, body) {
  const rnd = seeded(strSeed(type) + 5);
  const r = (a, b) => a + rnd() * (b - a);
  const screen = type === 'monitor' || type === 'laptop' || type === 'tv'; // these show their damage on the glass
  const list = body.map((g) => {
    const p = g.clone(), c = centreOf(p), s = sizeOf(p);
    const big = Math.max(s.x, s.y, s.z);
    const k = Math.min(0.2, 3.4 / big) * (screen && big > 24 ? 0 : big > 60 ? 0.8 : 1.6);
    turn(p, r(-k, k), r(-k, k), r(-k, k), c.x, c.y, c.z);
    if (rnd() < 0.35) tint(p, r(0.6, 0.8));
    return p;
  });
  const faces = screen ? [] : body.map((g) => ({ c: centreOf(g), s: sizeOf(g) })).sort((a, b) => b.s.x * b.s.y * b.s.z - a.s.x * a.s.y * a.s.z).slice(0, 2);
  for (const { c, s } of faces) {
    const onTop = s.x * s.z > s.x * s.y;
    for (let i = 0; i < 2; i++) {
      let u = r(-0.3, 0.3) * s.x, v = r(-0.25, 0.25) * (onTop ? s.z : s.y), a = r(0, 6.28);
      for (let k = 0; k < 4; k++) {
        const len = Math.min(s.x, onTop ? s.z : s.y) * r(0.12, 0.2);
        const mu = u + (Math.cos(a) * len) / 2, mv = v + (Math.sin(a) * len) / 2;
        const g = sbox(len * 1.1, onTop ? 0.5 : 1.3 - k * 0.2, onTop ? 1.6 - k * 0.3 : 0.5, '#2a2320', 0, 0, 0, 0, onTop ? -a : 0, onTop ? 0 : a, MATTE);
        if (Math.abs(mu) < s.x * 0.46 && Math.abs(mv) < (onTop ? s.z : s.y) * 0.46) list.push(onTop ? g.translate(c.x + mu, c.y + s.y / 2 + 0.4, c.z + mv) : g.translate(c.x + mu, c.y + mv, c.z + s.z / 2 + 0.4));
        u += Math.cos(a) * len; v += Math.sin(a) * len; a += r(-0.9, 0.9);
      }
    }
  }
  return bakeAO(merge(list));
}

// The most recognisable loose pieces, each centred on itself, to throw about at the moment of breaking.
function buildChunks(body) {
  return body.map((g) => ({ g, s: sizeOf(g) }))
    .map((e) => ({ ...e, big: Math.max(e.s.x, e.s.y, e.s.z), vol: e.s.x * e.s.y * e.s.z }))
    .filter((e) => e.big > 6 && e.big < 60)
    .sort((a, b) => b.vol - a.vol).slice(0, 5)
    .map(({ g, big }) => {
      const p = g.clone(), c = centreOf(p);
      p.translate(-c.x, -c.y, -c.z);
      return { geometry: p, x: c.x, y: c.y, z: c.z, r: big / 2 };
    });
}

// ------------------------------------------------------------------ wrecks ----
// A broken object leaves a wreck made of its own parts, so a smashed chair still reads as a chair: free-standing
// things topple, desks and tables collapse onto their legs, boxy machines are crushed, porcelain shatters. Screens
// go dark and monitors/TVs crack. Loose parts and chips lie around it until IT replaces the object. Each type has
// WRECK_VARIANTS variants and the object's id picks one, so every player (also one who joins later) sees the same
// wreck.
export const WRECK_VARIANTS = 3;
const WRECK_MODE = {
  desk: 'collapse', table: 'collapse', conference: 'collapse',
  printer: 'crush', coffee: 'crush', safe: 'crush', laptop: 'crush',
  toilet: 'shatter', sink: 'shatter', sofa: 'shatter', // a sofa loses its cushions and back
  lamp: 'snap', coatrack: 'snap', // too tall to fall over whole without going through a wall: the pole snaps
}; // everything else topples
// These stand free and may fall any way; the other tall things stand against a wall and fall forward (+z).
const TOPPLE_ANY_WAY = new Set(['monitor', 'tv', 'trash', 'plant', 'chair']);
const WRECK_DESK_TOP = 12; // a screen or laptop on a collapsed desk ends up about this high
// is o (a screen or laptop) standing on the desk or table d?
export function standsOn(o, d, types) {
  const t = types[d.type];
  const sideways = Math.abs(Math.sin(d.rot || 0)) > 0.7;
  const hw = (sideways ? t.h : t.w) / 2 + 4;
  const hd = (sideways ? t.w : t.h) / 2 + 4;
  return Math.abs(o.x - d.x) <= hw && Math.abs(o.y - d.y) <= hd;
}
export const wreckVariant = (id) => (Math.imul(id + 1, 2654435761) >>> 0) % WRECK_VARIANTS;
export const idNoise = (id, salt) => ((Math.imul(id + salt, 40503) >>> 0) % 1000) / 1000 - 0.5; // -0.5..0.5, fixed per id
const strSeed = (s) => {
  let h = 7;
  for (const ch of s) h = (h * 31 + ch.charCodeAt(0)) % 1000003;
  return h;
};
const _box3 = new THREE.Box3();
const _m = new THREE.Matrix4();
const _e = new THREE.Euler();
function boundsOf(list) {
  _box3.makeEmpty();
  for (const g of list) {
    g.computeBoundingBox();
    _box3.union(g.boundingBox);
  }
  return _box3;
}
function centreOf(g) {
  g.computeBoundingBox();
  return g.boundingBox.getCenter(new THREE.Vector3());
}
function sizeOf(g) {
  g.computeBoundingBox();
  return g.boundingBox.getSize(new THREE.Vector3());
}
function tint(g, k) {
  const c = g.attributes.color;
  for (let i = 0; i < c.count; i++) c.setXYZ(i, c.getX(i) * k, c.getY(i) * k, c.getZ(i) * k);
  return g;
}
// rotate a part about a pivot
function turn(g, rx, ry, rz, px, py, pz) {
  g.translate(-px, -py, -pz);
  g.applyMatrix4(_m.makeRotationFromEuler(_e.set(rx, ry, rz)));
  g.translate(px, py, pz);
  return g;
}
function restOnFloor(list, floor = 0) {
  const y = boundsOf(list).min.y;
  for (const g of list) g.translate(0, floor - y, 0);
}

function buildWreck(type, body, glow, t, variant, opts) {
  const rnd = seeded(strSeed(type) * 13 + variant * 7919);
  const r = (a, b) => a + rnd() * (b - a);
  const parts = body.map((g) => g.clone());
  // a bent, cracked look: every part is knocked a little out of place
  for (const g of parts) {
    const c = centreOf(g);
    turn(g, r(-0.1, 0.1), r(-0.1, 0.1), r(-0.1, 0.1), c.x, c.y, c.z);
    g.translate(r(-1.2, 1.2), 0, r(-1.2, 1.2));
  }
  // screens go dark, small lights go out
  let screen = null;
  for (const g of glow) {
    g.computeBoundingBox();
    const size = g.boundingBox.getSize(new THREE.Vector3());
    const area = size.x * size.y;
    if (area < 120) continue;
    const dark = paint(g.clone(), '#141922', GLOSS);
    parts.push(dark);
    if (!screen || area > screen.area) screen = { area, box: g.boundingBox.clone() };
  }
  if (screen && (type === 'monitor' || type === 'tv' || type === 'laptop')) {
    const b = screen.box;
    const bw = b.max.x - b.min.x;
    const bh = b.max.y - b.min.y;
    const cx = b.min.x + bw * r(0.35, 0.65);
    const cy = b.min.y + bh * r(0.35, 0.65);
    const n = 6 + Math.floor(rnd() * 3);
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + r(-0.3, 0.3);
      // stop at the edge of the screen
      const room = Math.min(Math.abs((Math.cos(a) > 0 ? b.max.x - cx : cx - b.min.x) / (Math.cos(a) || 1e-6)),
        Math.abs((Math.sin(a) > 0 ? b.max.y - cy : cy - b.min.y) / (Math.sin(a) || 1e-6)));
      const len = room * r(0.55, 0.95);
      parts.push(sbox(len, 0.8, 0.5, '#c9d6e8', cx + (Math.cos(a) * len) / 2, cy + (Math.sin(a) * len) / 2, b.max.z + 0.3, 0, 0, a));
    }
  }

  // knocked-off parts lie on the floor around the wreck
  const loose = [];
  const detach = (g) => {
    const c = centreOf(g);
    // lies on its widest side (a panel lies flat, it does not stand on its edge), a little askew
    const s = g.boundingBox.getSize(new THREE.Vector3());
    const thin = s.x < s.y && s.x < s.z ? 'x' : s.z < s.y ? 'z' : 'y';
    turn(g, thin === 'z' ? Math.PI / 2 : 0, 0, thin === 'x' ? Math.PI / 2 : 0, c.x, c.y, c.z);
    turn(g, r(-0.25, 0.25), r(0, Math.PI * 2), r(-0.25, 0.25), c.x, c.y, c.z);
    const a = r(0, Math.PI * 2);
    const d = r(0.35, 0.75);
    g.translate(Math.cos(a) * t.w * d - c.x, 0, Math.sin(a) * t.h * d - c.z);
    restOnFloor([g]);
    loose.push(g);
  };
  const mode = WRECK_MODE[type] || 'topple';
  let surface = null;
  let main = parts.slice(0, body.length);
  const extra = parts.slice(body.length); // dark screens and cracks stay with the main body
  if (mode === 'shatter' || mode === 'snap') main.push(...extra.splice(0)); // a lamp's bulb falls with the shade
  if (mode === 'shatter') {
    const top = boundsOf(main).max.y;
    const keep = [];
    for (const g of main) (centreOf(g).y < top * 0.45 ? keep : loose).push(g);
    main = keep;
    for (const g of loose.splice(0)) detach(g);
  } else if (mode === 'snap') {
    // long upright parts break: a stub stays, the upper piece falls; everything up top comes down
    const top = boundsOf(main).max.y;
    const keep = [];
    for (const g of main) {
      g.computeBoundingBox();
      const b = g.boundingBox;
      if (b.max.y - b.min.y > top * 0.4) {
        const upper = g.clone();
        const y0 = b.min.y;
        const k = r(0.3, 0.45);
        g.translate(0, -y0, 0).scale(1, k, 1).translate(0, y0, 0);
        upper.translate(0, -y0, 0).scale(1, 1 - k, 1).translate(0, y0, 0);
        keep.push(g);
        detach(upper);
      } else if (centreOf(g).y < top * 0.3) keep.push(g);
      else detach(g);
    }
    main = keep;
  } else if (main.length > 2) {
    // one to three of the smaller parts come off
    const vol = (g) => {
      g.computeBoundingBox();
      const s = g.boundingBox.getSize(new THREE.Vector3());
      return s.x * s.y * s.z;
    };
    const total = main.reduce((sum, g) => sum + vol(g), 0);
    const small = main.filter((g) => vol(g) < total * 0.2);
    const k = Math.min(small.length, 1 + Math.floor(rnd() * 3));
    for (let i = 0; i < k; i++) {
      const g = small.splice(Math.floor(rnd() * small.length), 1)[0];
      main.splice(main.indexOf(g), 1);
      detach(g);
    }
  }
  main.push(...extra);

  if (mode === 'topple') {
    const b = boundsOf(main);
    const [x0, y0, z0, x1, z1] = [b.min.x, b.min.y, b.min.z, b.max.x, b.max.z];
    const dir = TOPPLE_ANY_WAY.has(type) ? [0, 1, rnd() < 0.5 ? 2 : 3][variant % 3] : 0;
    const ang = (Math.PI / 2) * r(0.9, 1);
    for (const g of main) {
      if (dir === 0) turn(g, ang, 0, 0, 0, y0, z1); // forward, face down
      else if (dir === 1) turn(g, -ang, 0, 0, 0, y0, z0); // backward, face up
      else if (dir === 2) turn(g, 0, 0, ang, x0, y0, 0); // onto its left side
      else turn(g, 0, 0, -ang, x1, y0, 0); // onto its right side
    }
    restOnFloor(main);
    const yaw = r(-0.35, 0.35);
    for (const g of main) turn(g, 0, yaw, 0, 0, 0, 0);
  } else if (mode === 'crush') {
    const k = type === 'safe' ? r(0.75, 0.85) : r(0.4, 0.6);
    const rx = r(-0.08, 0.08);
    const rz = r(-0.12, 0.12);
    for (const g of main) {
      g.scale(1.06, k, 1.06);
      turn(g, rx, r(-0.05, 0.05), rz, 0, 0, 0);
    }
    restOnFloor(main);
  } else if (mode === 'collapse') {
    // the top falls; the legs and drawers fall over underneath
    const top = [];
    const legs = [];
    for (const g of main) {
      g.computeBoundingBox();
      (g.boundingBox.max.y > DESK_TOP - 9 && g.boundingBox.min.y > DESK_TOP * 0.4 ? top : legs).push(g);
    }
    for (const g of legs) {
      const c = centreOf(g);
      const a = (Math.PI / 2) * r(0.85, 1) * (rnd() < 0.5 ? 1 : -1);
      if (rnd() < 0.5) turn(g, a, 0, 0, c.x, c.y, c.z);
      else turn(g, 0, 0, a, c.x, c.y, c.z);
      g.translate(c.x * 0.12, 0, c.z * 0.12);
      restOnFloor([g]);
    }
    // tilted about the middle of the top: flat onto the fallen legs (variant 2), or one end on the floor and the
    // other still up on a broken leg
    const a = variant === 2 ? r(-0.04, 0.04) : Math.asin(Math.min(0.5, 22 / t.w)) * (variant === 0 ? 1 : -1);
    const rx = r(-0.05, 0.05);
    for (const g of top) turn(g, rx, 0, a, 0, DESK_TOP - 3, 0);
    restOnFloor(top, variant === 2 ? 5 : 0);
    // where the board's upper face now is, for the screens and laptops that fall onto it
    const board = top.reduce((best, g) => {
      g.computeBoundingBox();
      const s = g.boundingBox.getSize(new THREE.Vector3());
      return !best || s.x * s.z > best.area ? { g, area: s.x * s.z } : best;
    }, null);
    surface = board ? { y: centreOf(board.g).y + 3, slope: Math.tan(a) } : null;
    main = [...top, ...legs];
  } else {
    // shatter: the base stays, a little askew
    const rx = r(-0.08, 0.08);
    const rz = r(-0.08, 0.08);
    for (const g of main) turn(g, rx, 0, rz, 0, 0, 0);
    restOnFloor(main);
  }

  // chips on the floor, more for big things and for porcelain
  const pal = [...rubble(type)];
  if (type === 'chair' || type === 'sofa') pal[0] = (LOOKS[opts.look] || LOOKS.west).seat;
  const chips = [];
  const n = Math.round(Math.min(28, Math.max(8, (t.w * t.h) / 300)) * (mode === 'shatter' ? 1.6 : 1));
  for (let i = 0; i < n; i++) {
    const s = r(2, 6.5);
    const h = r(0.8, 2.2);
    const a = r(0, Math.PI * 2);
    const d = Math.sqrt(rnd());
    chips.push(sbox(s, h, s * r(0.5, 1.2), shade(pal[i % pal.length], r(0.55, 0.95)),
      Math.cos(a) * t.w * 0.62 * d, h / 2, Math.sin(a) * t.h * 0.62 * d, r(-0.25, 0.25), r(0, Math.PI * 2), r(-0.25, 0.25)));
  }
  const geo = bakeAO(merge([...main, ...loose, ...chips]));
  if (surface) geo.userData.surface = surface;
  return geo;
}
// Height of a collapsed desk or table's top under the point (x, z) in world units, or WRECK_DESK_TOP.
export function wreckSurfaceAt(rig, x, z) {
  const s = rig && rig.wreck.geometry.userData.surface;
  if (!s) return WRECK_DESK_TOP;
  const rot = rig.yaw + rig.wreck.rotation.y;
  const dx = x - rig.group.position.x;
  const dz = z - rig.group.position.z;
  const lx = dx * Math.cos(rot) - dz * Math.sin(rot); // along the table's long side
  return Math.max(2, s.y + lx * s.slope);
}
