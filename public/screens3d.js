// What the office reads: one atlas with everything a screen can show, plus the view outside and the prints on the
// walls. All drawn with canvas at start-up, so there is nothing to download. A lit part samples the atlas and is
// multiplied by its vertex colour; alpha 1 marks the parts whose picture changes per object (see makeScreenMaterial).

import * as THREE from 'three';
import { paint, place } from './geometry3d.js';

export const UI_FONT = '"Segoe UI", system-ui, -apple-system, BlinkMacSystemFont, Roboto, "Helvetica Neue", Arial, sans-serif';
const MONO = 'ui-monospace, Menlo, Consolas, monospace';
const ATLAS = 1024, CW = 256, CH = 160;
// cells, four to a row
export const SCREEN = { desk: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], tv: [12, 13, 14, 15], crash: [16, 17], cracked: 18, off: 19 };
export const SERVER_FRONT = [2, 806, 86, 214];
const WHITE_AT = [1000, 1000];

const rectUV = ([x, y, w, h]) => [(x + 1.5) / ATLAS, 1 - (y + h - 1.5) / ATLAS, (x + w - 1.5) / ATLAS, 1 - (y + 1.5) / ATLAS];
function setUV(g, u0, v0, u1, v1) {
  const uv = g.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, u0 + (u1 - u0) * uv.getX(i), v0 + (v1 - v0) * uv.getY(i));
}
function lampPart(w, h, rect, x, y, z, rx, a) {
  const g = new THREE.PlaneGeometry(w, h);
  setUV(g, ...rectUV(rect));
  const uv = g.attributes.uv;
  paint(g, '#ffffff', a);
  g.setAttribute('uv', uv);
  return place(g, x, y, z, rx);
}
// a screen showing cell 0; its owner moves it to another cell
export const screenQuad = (w, h, x, y, z, rx = 0) => lampPart(w, h, [0, 0, CW, CH], x, y, z, rx, 1);
export const screenPart = (w, h, rect, x, y, z, rx = 0) => lampPart(w, h, rect, x, y, z, rx, 0);
// a plain glowing part in its own paint (LEDs, lamp shades)
export function lit(g) {
  const n = g.attributes.position.count, uv = new Float32Array(n * 2), c = g.attributes.color;
  for (let i = 0; i < n; i++) { uv[i * 2] = WHITE_AT[0] / ATLAS; uv[i * 2 + 1] = 1 - WHITE_AT[1] / ATLAS; c.setW(i, 0); }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return g;
}
export const cellOffset = (cell) => [((cell % 4) * CW) / ATLAS, -(Math.floor(cell / 4) * CH) / ATLAS];
// the same lit geometry with its screens showing `cell`, for objects drawn outside their batch
export function withCell(geo, cell) {
  const g = geo.clone(), uv = g.attributes.uv, c = g.attributes.color, [du, dv] = cellOffset(cell);
  for (let i = 0; i < uv.count; i++) if (c.getW(i) > 0.5) uv.setXY(i, uv.getX(i) + du, uv.getY(i) + dv);
  return g;
}

// In a batch the per-instance colour carries the cell offset, so hundreds of screens show different work in one draw.
export function makeScreenMaterial(map) {
  const m = new THREE.MeshBasicMaterial({ map, vertexColors: true });
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <uv_vertex>', '#include <uv_vertex>\n#ifdef USE_INSTANCING_COLOR\n vMapUv += instanceColor.xy * color.a;\n#endif')
      .replace('#include <color_vertex>', 'vColor = color;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <color_fragment>', 'diffuseColor.rgb *= vColor.rgb;');
  };
  m.customProgramCacheKey = () => 'screen';
  return m;
}

export function canvasTexture(w, h, draw) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

// ---------------------------------------------------------- screen contents ----
const DRAW = [
  (c, R, T) => { // code, with the comment everybody leaves
    R(0, 0, 256, 160, '#1d2130'); R(0, 0, 256, 14, '#2a3045'); R(0, 0, 40, 160, '#242a3c'); R(0, 150, 256, 10, '#3a7bd5');
    for (let i = 0; i < 9; i++) R(8, 24 + i * 12, 14 + ((i * 7) % 14), 4, '#5a6687');
    const col = ['#c792ea', '#82aaff', '#c3e88d', '#f78c6c', '#89ddff'];
    for (let i = 0; i < 10; i++) { if (i === 4) continue; let x = 50 + [0, 10, 20, 20, 0, 20, 10, 0, 0, 10][i]; for (let k = 0; k < 3; k++) { const w = 14 + ((i * 13 + k * 29) % 38); R(x, 24 + i * 12, w, 5, col[(i + k * 2) % 5]); x += w + 6; } }
    T('// TODO: sửa sau', 50, 78, 13, '#ffd166', 'left', MONO);
  },
  (c, R) => { // a spreadsheet that goes on forever
    R(0, 0, 256, 160, '#ffffff'); R(0, 0, 256, 18, '#1f8a55'); R(0, 18, 256, 12, '#e8efe9'); R(0, 18, 22, 142, '#e8efe9');
    for (let y = 0; y < 11; y++) for (let x = 0; x < 6; x++) { R(23 + x * 39, 31 + y * 12, 38, 11, (x === 3 && y > 5) ? '#ffd9d2' : y % 2 ? '#f6faf7' : '#ffffff'); R(28 + x * 39, 35 + y * 12, 12 + ((x * 17 + y * 11) % 20), 3, x === 3 && y > 5 ? '#e5483a' : '#7d8b85'); }
    R(140, 91, 38, 11, 'rgba(31,138,85,.35)');
  },
  (c, R) => { // a design tool: move the logo 1 px
    R(0, 0, 256, 160, '#f0f0f4'); R(0, 0, 256, 14, '#2b2b36'); R(0, 14, 38, 146, '#ffffff'); R(214, 14, 42, 146, '#ffffff');
    R(58, 30, 62, 112, '#ffffff'); R(134, 30, 62, 112, '#ffffff'); R(58, 30, 62, 42, '#ff6b4e'); R(134, 30, 62, 42, '#2f8f8a'); R(66, 82, 40, 5, '#444'); R(66, 92, 46, 4, '#bbb'); R(66, 100, 38, 4, '#bbb'); R(66, 116, 30, 12, '#ff6b4e'); R(142, 82, 40, 5, '#444'); R(142, 92, 46, 4, '#bbb'); R(142, 116, 30, 12, '#2f8f8a');
    c.strokeStyle = '#3aa0ff'; c.lineWidth = 2; c.strokeRect(131, 27, 68, 118);
    for (let i = 0; i < 6; i++) { R(6, 24 + i * 14, 26, 5, '#d5d5de'); R(220, 24 + i * 16, 30, 7, ['#ff6b4e', '#2f8f8a', '#ffd84d', '#46689b', '#d5d5de', '#d5d5de'][i]); }
  },
  (c, R, T) => { // the sprint board: nothing in "done"
    R(0, 0, 256, 160, '#dfe8f2'); R(0, 0, 256, 20, '#2c5aa8'); T('SPRINT 47', 8, 11, 12, '#ffffff', 'left');
    ['TODO', 'DOING', 'DONE'].forEach((t, i) => { R(8 + i * 82, 28, 76, 126, '#c9d6e5'); T(t, 14 + i * 82, 37, 10, '#46566e', 'left'); });
    for (let i = 0; i < 5; i++) { R(12, 46 + i * 21, 68, 17, '#ffffff'); R(12, 46 + i * 21, 4, 17, ['#e5483a', '#ffb02e', '#e5483a', '#46689b', '#e5483a'][i]); R(20, 52 + i * 21, 40, 3, '#8a97a8'); }
    for (let i = 0; i < 4; i++) { R(94, 46 + i * 21, 68, 17, '#fff7d6'); R(102, 52 + i * 21, 44, 3, '#a0946a'); }
  },
  (c, R, T) => { // chat: "seen"
    R(0, 0, 256, 160, '#f7f8fb'); R(0, 0, 66, 160, '#4a3f6b'); for (let i = 0; i < 8; i++) R(10, 14 + i * 17, 40 - (i % 3) * 7, 5, i === 2 ? '#ffffff' : '#8d82b0');
    const b = (x, y, w, col, t, tc) => { c.fillStyle = col; c.beginPath(); c.roundRect(x, y, w, 24, 9); c.fill(); T(t, x + 9, y + 12.5, 13, tc, 'left'); };
    b(78, 12, 96, '#e4e7ef', 'Em ơi xong chưa?', '#333b4a'); b(78, 42, 68, '#e4e7ef', 'Gấp nha', '#333b4a'); b(166, 76, 80, '#3f7fc4', 'Dạ sắp rồi', '#ffffff'); T('Đã xem 08:01', 246, 110, 10, '#8b94a5', 'right'); R(78, 132, 168, 18, '#ffffff');
  },
  (c, R, T) => { // the inbox
    R(0, 0, 256, 160, '#ffffff'); R(0, 0, 256, 18, '#eef1f6'); R(0, 18, 52, 142, '#f6f8fb'); c.fillStyle = '#e5483a'; c.beginPath(); c.roundRect(5, 24, 42, 18, 6); c.fill(); T('999+', 26, 33.5, 12, '#ffffff');
    for (let i = 0; i < 8; i++) { R(58, 24 + i * 17, 192, 15, i < 4 ? '#eaf2ff' : '#ffffff'); R(62, 29 + i * 17, 5, 5, i < 4 ? '#3f7fc4' : '#c9d1dc'); R(74, 29 + i * 17, 36, 4, i < 4 ? '#222b3a' : '#9aa5b5'); R(118, 29 + i * 17, 60 + ((i * 23) % 60), 4, '#aab4c2'); }
  },
  (c, R, T) => { // a video call with one sleeper
    R(0, 0, 256, 160, '#20242e'); const F = ['#f0c39a', '#c98d62', '#f4d3b4', '#e0ac82', '#8d5a3b', '#f0c39a'];
    for (let i = 0; i < 6; i++) { const x = 6 + (i % 3) * 83, y = 6 + Math.floor(i / 3) * 66; R(x, y, 78, 61, ['#4fa39b', '#e6b557', '#5a6f98', '#d98a7a', '#6d9f73', '#8878b8'][i]); if (i === 4) { T('MUTED', x + 39, y + 31, 13, '#ffffff'); continue; } c.fillStyle = ['#2f3a4c', '#8a3b3b', '#f1f0ec', '#46689b', '', '#2f8f8a'][i]; c.beginPath(); c.ellipse(x + 39, y + 61, 25, 17, 0, Math.PI, 0); c.fill(); c.fillStyle = F[i]; c.beginPath(); c.arc(x + 39, y + 29, 13, 0, 7); c.fill(); c.fillStyle = '#2a211d'; c.beginPath(); c.arc(x + 39, y + 25, 13.5, Math.PI, 0); c.fill(); }
    R(98, 139, 60, 15, '#39404f'); c.fillStyle = '#e5483a'; c.beginPath(); c.arc(128, 146.5, 6, 0, 7); c.fill();
  },
  (c, R, T) => { // a terminal stuck at 99%
    R(0, 0, 256, 160, '#12161f'); T('$ npm run deploy', 10, 18, 14, '#7ee0a1', 'left', MONO); for (let i = 0; i < 4; i++) { R(10, 34 + i * 13, 90 + ((i * 47) % 100), 4, '#5b6880'); }
    T('building... 99%', 10, 100, 14, '#ffd166', 'left', MONO); R(10, 114, 236, 12, '#2a3242'); R(10, 114, 233, 12, '#ffd166'); T('ETA: 3 ngày', 10, 144, 13, '#ff8a75', 'left', MONO);
  },
  (c, R) => { // solitaire, quickly hidden
    R(0, 0, 256, 160, '#1f7a4a'); const card = (x, y, red) => { c.fillStyle = '#ffffff'; c.beginPath(); c.roundRect(x, y, 28, 40, 4); c.fill(); R(x + 5, y + 5, 7, 7, red ? '#e5483a' : '#222b3a'); R(x + 10, y + 18, 9, 12, red ? '#e5483a' : '#222b3a'); };
    for (let i = 0; i < 7; i++) for (let k = 0; k <= i % 4; k++) card(8 + i * 35, 60 + k * 15, (i + k) % 2); card(8, 8, 1); card(148, 8, 0); card(183, 8, 1); R(43, 8, 28, 40, '#2c5aa8');
  },
  (c, R, T) => { // the cat video
    R(0, 0, 256, 160, '#181a20'); R(0, 0, 256, 136, '#ffcf8f'); R(0, 96, 256, 40, '#d98f5a');
    c.fillStyle = '#5b5148'; c.beginPath(); c.ellipse(128, 104, 48, 34, 0, 0, 7); c.fill(); c.beginPath(); c.arc(128, 62, 30, 0, 7); c.fill(); c.beginPath(); c.moveTo(101, 52); c.lineTo(103, 20); c.lineTo(124, 36); c.moveTo(155, 52); c.lineTo(153, 20); c.lineTo(132, 36); c.fill();
    c.fillStyle = '#c9f26c'; c.beginPath(); c.arc(116, 60, 7, 0, 7); c.arc(140, 60, 7, 0, 7); c.fill(); R(114, 54, 4, 12, '#1b1b1b'); R(138, 54, 4, 12, '#1b1b1b'); R(125, 71, 6, 4, '#ff9aa8');
    R(8, 145, 240, 5, '#4a4e59'); R(8, 145, 150, 5, '#e5483a');
  },
  (c, R) => { // analytics
    R(0, 0, 256, 160, '#f4f6fa'); for (let i = 0; i < 3; i++) { R(8 + i * 82, 8, 76, 34, '#ffffff'); R(14 + i * 82, 15, 28, 4, '#a3adbb'); R(14 + i * 82, 25, 44, 9, ['#2f8f8a', '#e6a52e', '#ff6b4e'][i]); }
    R(8, 50, 150, 102, '#ffffff'); R(166, 50, 82, 102, '#ffffff'); for (let i = 0; i < 8; i++) R(17 + i * 17, 142 - [20, 34, 28, 48, 40, 62, 55, 78][i], 11, [20, 34, 28, 48, 40, 62, 55, 78][i], i === 7 ? '#ff6b4e' : '#4fa39b');
    let a = -1.57; [[0.5, '#46689b'], [0.3, '#e6b557'], [0.2, '#ff6b4e']].forEach(([k, col]) => { c.fillStyle = col; c.beginPath(); c.moveTo(207, 101); c.arc(207, 101, 30, a, a + k * 6.283); c.fill(); a += k * 6.283; });
  },
  (c, R, T) => { // annual leave request
    R(0, 0, 256, 160, '#eef3f0'); R(40, 14, 176, 132, '#ffffff'); T('ĐƠN XIN NGHỈ PHÉP', 128, 32, 14, '#333b4a'); for (let i = 0; i < 4; i++) R(56, 48 + i * 11, 144 - (i % 2) * 30, 4, '#c3cbd6');
    c.save(); c.translate(150, 116); c.rotate(-0.2); c.strokeStyle = '#e5483a'; c.lineWidth = 4; c.strokeRect(-52, -15, 104, 30); T('TỪ CHỐI', 0, 1, 20, '#e5483a'); c.restore();
  },
  (c, R, T) => { // TV: the numbers
    R(0, 0, 256, 160, '#1f3550'); T('DOANH THU QUÝ NÀY', 14, 20, 15, '#ffffff', 'left'); R(14, 32, 228, 2, '#3f5f86');
    const h = [22, 36, 30, 52, 46, 70, 88]; for (let i = 0; i < 7; i++) R(20 + i * 32, 144 - h[i], 21, h[i], i === 6 ? '#ff6b4e' : ['#5ec7b8', '#e6b557'][i % 2]); c.strokeStyle = '#ffffff'; c.lineWidth = 3; c.beginPath(); h.forEach((v, i) => (i ? c.lineTo(30 + i * 32, 134 - v) : c.moveTo(30, 134 - v))); c.stroke();
  },
  (c, R, T) => { // TV: the honest slide
    R(0, 0, 256, 160, '#fff6e2'); R(0, 0, 12, 160, '#ff6b4e'); T('Cuộc họp này', 132, 52, 25, '#2c333f'); T('có thể là 1 email', 132, 84, 25, '#2c333f'); T('Trang 1 / 86', 132, 132, 13, '#a08d6c');
  },
  (c, R, T) => { // TV: town hall
    R(0, 0, 256, 160, '#2d4f8f'); c.fillStyle = 'rgba(255,255,255,.08)'; for (let i = 0; i < 5; i++) { c.beginPath(); c.arc(214, 24, 26 + i * 26, 0, 7); c.fill(); }
    T('BREAK ROOM', 18, 56, 28, '#ffffff', 'left'); T('XẢ STRESS CÙNG ĐỒNG NGHIỆP', 18, 84, 12.5, '#ffd84d', 'left'); R(18, 102, 60, 6, '#ff6b4e');
  },
  (c, R, T) => { // TV: karaoke night in the lounge
    R(0, 0, 256, 160, '#40235f'); for (let i = 0; i < 26; i++) { c.fillStyle = ['#ff6b4e', '#ffd84d', '#5ec7b8', '#ff8fd0'][i % 4]; c.beginPath(); c.arc((i * 71) % 256, (i * 43) % 100, 2 + (i % 3), 0, 7); c.fill(); }
    T('♪ KARAOKE ♪', 128, 60, 27, '#ffffff'); R(30, 116, 196, 14, '#6b4a92'); R(30, 116, 92, 14, '#ffd84d');
  },
  (c, R, T) => { // blue screen
    R(0, 0, 256, 160, '#1f6fd0'); T(':(', 22, 44, 48, '#ffffff', 'left'); T('Máy của bạn bị đập.', 22, 88, 16, '#ffffff', 'left'); T('Vui lòng gọi IT.', 22, 110, 16, '#cfe4ff', 'left'); R(22, 128, 120, 5, '#7fb2ee');
    crack(c, 178, 60, 11);
  },
  (c, R) => { // glitch
    R(0, 0, 256, 160, '#101420'); for (let i = 0; i < 34; i++) R((i * 53) % 220, i * 4.7, 30 + ((i * 37) % 120), 2 + (i % 4), ['#ff3d6a', '#38e0ff', '#ffe14d', '#ffffff', '#30384c', '#30384c'][i % 6]); crack(c, 90, 90, 5);
  },
  (c, R) => { R(0, 0, 256, 160, '#1a2130'); crack(c, 120, 74, 3); },
  (c, R) => R(0, 0, 256, 160, '#141922'),
];
function crack(c, x, y, seed) {
  c.strokeStyle = 'rgba(235,245,255,.95)';
  const pts = [];
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * 6.283 + Math.sin(seed * 9 + i * 5) * 0.3;
    c.lineWidth = 2.2;
    c.beginPath(); c.moveTo(x, y);
    let px = x, py = y;
    for (let k = 1; k < 5; k++) { const l = 22 + 9 * k; px += Math.cos(a + Math.sin(k * 7 + i + seed) * 0.4) * l; py += Math.sin(a + Math.sin(k * 7 + i + seed) * 0.4) * l; c.lineTo(px, py); if (k === 1) pts.push([px, py]); }
    c.stroke();
  }
  c.lineWidth = 1.4; c.beginPath(); pts.forEach(([px, py], i) => (i ? c.lineTo(px, py) : c.moveTo(px, py))); c.closePath(); c.stroke();
  c.fillStyle = 'rgba(255,255,255,.85)'; c.beginPath(); c.arc(x, y, 5, 0, 7); c.fill();
}

export function makeScreenAtlas() {
  return canvasTexture(ATLAS, ATLAS, (c) => {
    c.fillStyle = '#000'; c.fillRect(0, 0, ATLAS, ATLAS);
    const R = (x, y, w, h, col) => { c.fillStyle = col; c.fillRect(x, y, w, h); };
    const T = (t, x, y, size, col, align = 'center', font = UI_FONT) => { c.font = '800 ' + size + 'px ' + font; c.textAlign = align; c.textBaseline = 'middle'; c.fillStyle = col; c.fillText(t, x, y); };
    DRAW.forEach((draw, i) => {
      c.save();
      c.translate((i % 4) * CW, Math.floor(i / 4) * CH);
      c.beginPath(); c.rect(0, 0, CW, CH); c.clip();
      draw(c, R, T);
      c.restore();
    });
    // the front of a server rack
    const [x0, y0, w, h] = SERVER_FRONT;
    R(x0, y0, w, h, '#2a3446');
    const led = ['#3dff9a', '#3dff9a', '#5cc4ff', '#ffc44d', '#ff6b4e'];
    for (let i = 0; i < 11; i++) {
      const y = y0 + 5 + i * 18.8;
      R(x0 + 4, y, w - 8, 15, i % 4 === 2 ? '#4a5a75' : '#3a475e');
      for (let k = 0; k < 6; k++) R(x0 + 10 + k * 7, y + 4, 4, 7, '#1f2736');
      for (let k = 0; k < 4; k++) R(x0 + 56 + k * 6, y + 5, 3.5, 4.5, led[(i * 3 + k * 2) % 5]);
    }
    R(980, 980, 40, 40, '#ffffff');
  });
}

// ------------------------------------------------------- outside and on the walls ----
// A late-afternoon city. Repeats sideways, so neighbouring windows show different parts of one view.
export function makeSkyline() {
  const t = canvasTexture(1024, 256, (c, w, h) => {
    for (let y = 0; y < h; y++) { // plain rows, not a canvas gradient
      const k = y / h, a = [126, 196, 240], b = [255, 226, 178];
      c.fillStyle = 'rgb(' + a.map((v, i) => Math.round(v + (b[i] - v) * k ** 1.3)).join() + ')';
      c.fillRect(0, y, w, 1);
    }
    c.fillStyle = 'rgba(255,255,255,.85)';
    for (const [x, y, s] of [[90, 60, 1], [420, 38, 1.4], [730, 74, 0.9], [940, 44, 1.1]]) for (const [dx, dy, r] of [[-22, 4, 13], [0, -4, 18], [22, 3, 14], [40, 7, 9]]) { c.beginPath(); c.arc(x + dx * s, y + dy * s, r * s, 0, 7); c.fill(); }
    const row = (col, win, base, seed, wide) => {
      for (let x = 0, i = 0; x < w; i++) {
        const bw = wide + ((i * seed) % 5) * 9, bh = base + ((i * seed * 7) % 11) * 9;
        c.fillStyle = col; c.fillRect(x, h - bh, Math.min(bw, w - x) - 3, bh);
        c.fillStyle = win; for (let yy = h - bh + 9; yy < h - 6; yy += 13) for (let xx = x + 6; xx < x + bw - 10; xx += 11) if ((xx * 7 + yy * 3 + i) % 5 > 1) c.fillRect(xx, yy, 5, 6);
        x += bw;
      }
    };
    row('#a9c4d6', '#c4d9e5', 60, 3, 46);
    row('#7fa2bb', '#ffe9b0', 34, 7, 58);
    // the tower with the disc everybody recognises
    c.fillStyle = '#6f93b0'; c.beginPath(); c.moveTo(596, h); c.lineTo(602, 40); c.quadraticCurveTo(612, 18, 620, 40); c.lineTo(630, h); c.fill(); c.beginPath(); c.ellipse(604, 96, 26, 6, 0, 0, 7); c.fill();
  });
  t.wrapS = THREE.RepeatWrapping;
  return t;
}

// All the prints on the walls share one texture: posters, a clock, the exit sign and the company banner.
export const PRINT = {
  posters: [0, 1, 2, 3, 4, 5].map((i) => [i * 168, 0, 160, 220]),
  clock: [0, 232, 128, 128], exit: [140, 232, 256, 64], board: [410, 232, 340, 170], safety: [760, 232, 256, 170], mat: [140, 304, 256, 128], banner: [0, 440, 1024, 72],
};
export const printUV = (geo, [x, y, w, h]) => { setUV(geo, (x + 1) / 1024, 1 - (y + h - 1) / 512, (x + w - 1) / 1024, 1 - (y + 1) / 512); return geo; };
export function makePrints() {
  return canvasTexture(1024, 512, (c) => {
    c.fillStyle = '#efe9df'; c.fillRect(0, 0, 1024, 512);
    const T = (t, x, y, size, col, room = 1e4, align = 'center') => { // shrinks to fit: fonts differ between systems
      c.font = '800 ' + size + 'px ' + UI_FONT;
      const k = Math.min(1, room / c.measureText(t).width);
      if (k < 1) c.font = '800 ' + Math.floor(size * k) + 'px ' + UI_FONT;
      c.textAlign = align; c.textBaseline = 'middle'; c.fillStyle = col; c.fillText(t, x, y);
    };
    const P = [
      ['DEADLINE', 'là hôm qua', '#ff6b4e', '#fff6e2', (x) => { c.beginPath(); c.arc(x, 92, 34, 0, 7); c.fillStyle = '#fff6e2'; c.fill(); c.strokeStyle = '#2c333f'; c.lineWidth = 6; c.beginPath(); c.moveTo(x, 92); c.lineTo(x, 70); c.moveTo(x, 92); c.lineTo(x + 16, 100); c.stroke(); }],
      ['KPI', 'chỉ có tăng', '#2f8f8a', '#fff6e2', (x) => { [22, 36, 54, 78].forEach((h, i) => { c.fillStyle = i === 3 ? '#ffd84d' : '#fff6e2'; c.fillRect(x - 46 + i * 24, 134 - h, 18, h); }); }],
      ['TEAMWORK', 'đập chung cho vui', '#46689b', '#ffffff', (x) => { ['#ffd84d', '#ff6b4e', '#5ec7b8'].forEach((k, i) => { c.fillStyle = k; c.beginPath(); c.arc(x - 30 + i * 30, 74, 14, 0, 7); c.fill(); c.beginPath(); c.ellipse(x - 30 + i * 30, 122, 19, 30, 0, Math.PI, 0); c.fill(); }); }],
      ['HỌP 8:00', 'đi trễ bao trà sữa', '#e6b557', '#2c333f', (x) => { c.fillStyle = '#fff6e2'; c.beginPath(); c.moveTo(x - 26, 58); c.lineTo(x + 26, 58); c.lineTo(x + 19, 130); c.lineTo(x - 19, 130); c.fill(); c.fillStyle = '#c58d62'; c.fillRect(x - 21, 78, 42, 34); c.fillStyle = '#2c333f'; for (let i = 0; i < 5; i++) { c.beginPath(); c.arc(x - 14 + i * 7, 122 - (i % 2) * 7, 4, 0, 7); c.fill(); } c.fillRect(x + 4, 36, 6, 30); }],
      ['HÍT THỞ', 'rồi hãy đập', '#6d9f73', '#ffffff', (x) => { c.fillStyle = '#ffffff'; for (let i = 0; i < 5; i++) { c.save(); c.translate(x, 122); c.rotate((i - 2) * 0.5); c.beginPath(); c.ellipse(0, -34, 11, 34, 0, 0, 7); c.fill(); c.restore(); } }],
      ['WI-FI', 'mật khẩu: hỏi IT', '#7f6bb3', '#ffffff', (x) => { c.strokeStyle = '#ffffff'; c.lineWidth = 9; for (let i = 1; i < 4; i++) { c.beginPath(); c.arc(x, 128, i * 19, -2.35, -0.79); c.stroke(); } c.fillStyle = '#ffffff'; c.beginPath(); c.arc(x, 126, 7, 0, 7); c.fill(); }],
    ];
    P.forEach(([a, b, bg, fg, art], i) => { const x = i * 168; c.fillStyle = '#ffffff'; c.fillRect(x, 0, 160, 220); c.fillStyle = bg; c.fillRect(x + 7, 7, 146, 206); art(x + 80); T(a, x + 80, 166, 29, fg, 132); T(b, x + 80, 194, 15, fg, 132); });
    // clock: always five to five
    c.fillStyle = '#2c333f'; c.beginPath(); c.arc(64, 296, 62, 0, 7); c.fill(); c.fillStyle = '#ffffff'; c.beginPath(); c.arc(64, 296, 53, 0, 7); c.fill();
    c.strokeStyle = '#2c333f'; c.lineCap = 'round'; for (let i = 0; i < 12; i++) { const a = i * 0.5236; c.lineWidth = i % 3 ? 3 : 6; c.beginPath(); c.moveTo(64 + Math.cos(a) * 46, 296 + Math.sin(a) * 46); c.lineTo(64 + Math.cos(a) * 41, 296 + Math.sin(a) * 41); c.stroke(); }
    c.lineWidth = 7; c.beginPath(); c.moveTo(64, 296); c.lineTo(64 + 13, 296 + 25); c.stroke(); c.lineWidth = 5; c.beginPath(); c.moveTo(64, 296); c.lineTo(64 - 18, 296 - 33); c.stroke(); c.fillStyle = '#ff6b4e'; c.beginPath(); c.arc(64, 296, 5, 0, 7); c.fill();
    c.fillStyle = '#17915a'; c.fillRect(140, 232, 256, 64); T('EXIT · LỐI RA', 268, 265, 36, '#ffffff', 236);
    // whiteboard
    c.fillStyle = '#ffffff'; c.fillRect(410, 232, 340, 170); T('Kế hoạch Q1', 430, 256, 24, '#2c5aa8', 200, 'left'); T('1. Đập bàn', 432, 292, 21, '#2c333f', 180, 'left'); T('2. Gọi IT', 432, 322, 21, '#2c333f', 180, 'left'); T('3. Lặp lại', 432, 352, 21, '#2c333f', 180, 'left');
    c.strokeStyle = '#e5483a'; c.lineWidth = 5; c.beginPath(); c.moveTo(600, 372); c.lineTo(640, 330); c.lineTo(670, 344); c.lineTo(728, 262); c.moveTo(728, 262); c.lineTo(706, 270); c.moveTo(728, 262); c.lineTo(728, 286); c.stroke();
    // the safety record
    c.fillStyle = '#ffd84d'; c.fillRect(760, 232, 256, 170); c.fillStyle = '#2c333f'; c.fillRect(768, 240, 240, 44); T('SỐ NGÀY AN TOÀN', 888, 263, 24, '#ffd84d', 220); T('KHÔNG AI ĐẬP ĐỒ', 888, 304, 20, '#2c333f', 226); c.fillStyle = '#ffffff'; c.fillRect(844, 320, 88, 72); T('0', 888, 359, 66, '#e5483a');
    // door mat
    c.fillStyle = '#17915a'; c.fillRect(140, 304, 256, 128); c.strokeStyle = '#c9ffe2'; c.lineWidth = 5; c.strokeRect(148, 312, 240, 112); c.lineCap = 'butt'; T('◀ EXIT', 268, 370, 48, '#ffffff', 210);
    c.fillStyle = '#ff6b4e'; c.fillRect(0, 440, 1024, 72); T('BREAK ROOM · XẢ STRESS CÙNG ĐỒNG NGHIỆP', 512, 478, 44, '#ffffff', 960);
  });
}
