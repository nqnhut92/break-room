'use strict';

// What a blow looks like, with real input, a real server and real WebGL: the floating text must be at its target from
// the first frame anyone can see, our own blows must not wait for the network, and nothing may be compiled, refused or
// pulled back while playing. npm run test:impact (IMPACT_ROOT=<checkout> runs it against another version).
const assert = require('assert/strict');
const net = require('net');
const path = require('path');
const { chromium } = require('playwright');
const root = path.resolve(process.env.IMPACT_ROOT || path.join(__dirname, '..'));
const { createApp } = require(path.join(root, 'server'));
const { WORLD, OBJECTS } = require(path.join(root, 'lib/world'));

const RTT = 160;
// A slow line in front of the server: everything arrives in order, half a round trip late.
function slowLine(port) {
  const late = (from, to) => {
    from.on('data', (d) => setTimeout(() => to.writable && to.write(d), RTT / 2));
    from.on('close', () => setTimeout(() => to.destroy(), RTT / 2));
    from.on('error', () => {});
  };
  const server = net.createServer((a) => { const b = net.connect(port, '127.0.0.1'); late(a, b); late(b, a); });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)));
}

// Runs in the page before the game. After each of the game's own frames, compares where every visible text really is with
// where the camera of that very frame puts the point it belongs to. The camera may move; the difference may not.
function watch() {
  const W = window.watched = { sent: [], got: [], texts: [], links: 0, socket: null, camera: null, points: new Map() };
  const seen = new Map(), raf = window.requestAnimationFrame.bind(window);
  window.requestAnimationFrame = (cb) => raf((ts) => {
    cb(ts);
    for (const el of document.querySelectorAll('.ftext')) {
      if (getComputedStyle(el).display === 'none') continue;
      if (!seen.has(el)) { seen.set(el, { text: el.textContent, at: [] }); W.texts.push(seen.get(el)); }
      const r = el.getBoundingClientRect(), point = W.points.get(el);
      if (!point || !W.camera) continue;
      // it rises from its starting height (and starts higher when stacked on others): sideways exact, upwards within that
      const low = W.project(point.x, point.y, point.z), high = W.project(point.x, point.y + 240, point.z);
      const x = r.x + r.width / 2, y = r.y + r.height / 2, t = Math.min(1, Math.max(0, (low.y - y) / (low.y - high.y)));
      seen.get(el).at.push(Math.hypot(x - (low.x + (high.x - low.x) * t), y - (low.y + (high.y - low.y) * t)));
    }
  });
  const link = WebGL2RenderingContext.prototype.linkProgram;
  WebGL2RenderingContext.prototype.linkProgram = function (p) { W.links++; return link.call(this, p); };
  const Original = window.WebSocket;
  window.WebSocket = class extends Original {
    constructor(...args) {
      super(...args);
      W.socket = this;
      this.addEventListener('message', (e) => W.got.push({ at: performance.now(), ...JSON.parse(e.data) }));
    }
    send(d) { W.sent.push({ at: performance.now(), ...JSON.parse(d) }); super.send(d); }
  };
}

async function join(browser, port, name, { touch = false, quality = 'high', size = { width: 800, height: 500 } } = {}) {
  const page = await browser.newPage({ viewport: touch ? { width: 844, height: 390 } : size, isMobile: touch, hasTouch: touch });
  page.failures = [];
  page.on('pageerror', (e) => page.failures.push(e.message));
  await page.addInitScript(watch);
  await page.addInitScript((q) => localStorage.setItem('br-gfx2', q), quality);
  await page.goto(`http://127.0.0.1:${port}/?room=br-1`);
  await page.fill('#nameInput', name);
  await page.click('#joinBtn');
  await page.waitForFunction(() => window.__gameTest?.S.joined);
  await page.waitForTimeout(2500); // the office is built and its shaders are warm
  await page.evaluate(() => {
    const { S, scene } = window.__gameTest, hit = scene.fx.hit, floatText = scene.fx.floatText, render = scene.renderer.render;
    scene.renderer.render = (what, camera) => { watched.camera = camera; return render.call(scene.renderer, what, camera); };
    watched.project = (x, y, z) => {
      const p = watched.camera.position.clone().set(x, y, z).project(watched.camera), box = document.getElementById('c').getBoundingClientRect();
      return { x: box.x + (p.x + 1) / 2 * box.width, y: box.y + (1 - p.y) / 2 * box.height };
    };
    scene.fx.floatText = (x, y, z, ...rest) => { floatText(x, y, z, ...rest); watched.points.set([...document.querySelectorAll('.ftext')].at(-1), { x, y, z }); };
    watched.knocks = [];
    scene.fx.hit = (id, ...rest) => { watched.knocks.push({ id, at: performance.now() }); return hit(id, ...rest); };
    watched.sent.length = watched.got.length = watched.texts.length = watched.links = 0;
    watched.me = () => S.players.get(S.me);
  });
  return page;
}

// Hold the smash control and walk: keys on a computer, two thumbs on a phone.
async function smashAndWalk(page, steps, ms, touch) {
  if (!touch) {
    await page.keyboard.down('Space');
    for (const key of steps) { if (key) await page.keyboard.down(key); await page.waitForTimeout(ms); if (key) await page.keyboard.up(key); }
    await page.keyboard.up('Space');
    return;
  }
  const cdp = await page.context().newCDPSession(page);
  const [stick, button] = [await page.locator('#joystick').boundingBox(), await page.locator('#smashBtn').boundingBox()];
  const smash = { id: 2, x: button.x + button.width / 2, y: button.y + button.height / 2 };
  const way = { d: [1, 0], a: [-1, 0], w: [0, -1], s: [0, 1] };
  const send = (type, touchPoints) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints });
  for (const key of steps) {
    const thumb = key && { id: 1, x: stick.x + stick.width * (0.5 + way[key][0] * 0.3), y: stick.y + stick.height * (0.5 + way[key][1] * 0.3) };
    await send('touchStart', thumb ? [thumb] : [smash]);
    if (thumb) await send('touchStart', [thumb, smash]);
    await page.waitForTimeout(ms);
    await send('touchEnd', []);
  }
}

let passed = 0;
const ok = (name) => { passed++; console.log('ok - ' + name); };

async function main() {
  Object.assign(WORLD.spawn, { x: 1580, y: 520, rx: 0, ry: 0 }); // between desks: desk, laptop, monitor, chair, bin in reach
  const app = createApp({ env: {}, bossEnabled: false, moleEnabled: false, spawnProtectionMs: 0, log: () => {} });
  const port = await app.start(0);
  const line = await slowLine(port);
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, headless: true,
    args: ['--mute-audio', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  try {
    for (const touch of [false, true]) {
      const tag = touch ? 'phone' : 'desktop';
      const page = await join(browser, port, tag, { touch, quality: touch ? 'low' : 'high' });
      await smashAndWalk(page, [null, 'd', 'a'], 700, touch);
      // finished texts go away (software frames are long and game time is capped per frame, so this may take a while)
      await page.waitForFunction(() => !document.querySelector('.ftext'), null, { timeout: 20000 });
      const r = await page.evaluate(() => ({ texts: watched.texts }));
      assert.ok(r.texts.filter((t) => t.at.length > 3).length >= 5, `${tag}: enough texts to judge (${r.texts.length})`);
      for (const { text, at } of r.texts) for (const [frame, off] of at.entries()) {
        assert.ok(off < 6, `${tag}: "${text}" is ${Math.round(off)} px away from its target in visible frame ${frame + 1}`);
      }
      ok(`${tag}: ${r.texts.length} texts are at their target in every visible frame, standing and walking, and then go away`);

      const text = await page.evaluate(async () => {
        const { S, scene } = window.__gameTest, me = watched.me();
        scene.fx.floatText(me.x, 60, me.y, 'PROBE', '#fff', 20);
        const el = [...document.querySelectorAll('.ftext')].find((e) => e.textContent === 'PROBE');
        const before = getComputedStyle(el).display; // a frame the phone skips would show it like this
        el.getAnimations().forEach((a) => a.cancel());
        scene.update(0.001, S);
        const centre = () => { const r = el.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; };
        const full = centre(), spots = [];
        for (const scale of [0.4, 1.25]) { el.style.scale = scale; spots.push(centre()); }
        return { before, full, spots };
      });
      assert.equal(text.before, 'none', `${tag}: a text is not shown before a frame has placed it`);
      for (const s of text.spots) assert.ok(Math.hypot(s.x - text.full.x, s.y - text.full.y) < 1.5, `${tag}: the pop scales the text in place, not its way from the corner`);
      ok(`${tag}: a text stays hidden until it is placed, and its pop does not move it`);
      assert.deepEqual(page.failures, []);
      await page.close();
    }

    // Two people on a slow line.
    const small = { quality: 'low', size: { width: 560, height: 360 } };
    const a = await join(browser, line.address().port, 'A', small);
    WORLD.spawn.y = 880; // B stands in the next aisle: a colleague within reach would be hit instead of the furniture
    const b = await join(browser, line.address().port, 'B', small);
    await b.evaluate(() => { __gameTest.scene.renderer.render = () => {}; }); // its state is checked, not its picture: leave the processor to A
    await smashAndWalk(a, [null, null, null, 'd', 'a', 'd', 'a', 's', 'w'], 600);
    await a.waitForTimeout(RTT * 3);
    const own = await a.evaluate(() => ({ hits: watched.sent.filter((m) => m.t === 'hit'), knocks: watched.knocks, links: watched.links,
      echoes: watched.got.filter((m) => m.t === 'hit').map((m) => m.id), breaks: watched.got.filter((m) => m.t === 'break').length,
      hp: __gameTest.S.objects.map((o) => o.hp), at: { x: watched.me().x, y: watched.me().y }, id: __gameTest.S.me }));
    assert.ok(own.hits.length >= 8 && own.breaks >= 1, `enough blows to judge (${own.hits.length}, ${own.breaks} broken)`);
    for (const h of own.hits) assert.ok(own.knocks.some((k) => k.id === h.id && Math.abs(k.at - h.at) < 30), 'a blow is seen when it is struck, not a round trip later');
    assert.equal(own.knocks.length, own.hits.length, 'the answer to a blow does not show it a second time');
    ok(`${own.hits.length} blows at ${RTT} ms round trip are each shown at once and exactly once`);

    const other = await b.evaluate((id) => ({ knocks: watched.knocks.map((k) => k.id), hp: __gameTest.S.objects.map((o) => o.hp), at: { x: __gameTest.S.players.get(id).x, y: __gameTest.S.players.get(id).y } }), own.id);
    assert.deepEqual(other.knocks, own.echoes, 'the other player sees every counted blow once, in order');
    assert.deepEqual(other.hp, own.hp, 'both players agree on the health of every object');
    assert.ok(Math.hypot(other.at.x - own.at.x, other.at.y - own.at.y) < 3, 'both players agree where A stands');
    ok('the other player sees the same blows, damage and place');

    // A hit on something another blow has just broken is rightly ignored; one refused for distance is not.
    const refused = own.hits.filter((h) => { const i = own.echoes.indexOf(h.id); if (i >= 0) own.echoes.splice(i, 1); return i < 0; });
    assert.ok(refused.every((h) => own.hp[h.id] === 0), `blows struck while walking count (${refused.filter((h) => own.hp[h.id] > 0).length} of ${own.hits.length} were refused)`);
    ok('blows struck while walking are not refused for being out of reach');

    assert.equal(own.links, 0, 'no shader is compiled by the first blows, breaks and repairs');
    const seenLater = await a.evaluate(async () => {
      const { S } = window.__gameTest, before = watched.links, frames = (n) => new Promise((done) => { const step = () => (n-- ? requestAnimationFrame(step) : done()); step(); });
      const o = S.objects.find((x) => x.type === 'bookcase'), me = watched.me();
      Object.assign(me, { x: o.x, y: o.y - 40 }); // behind something tall: it turns see-through
      window.__gameTest.scene.cameraTo(me.x, me.y);
      await frames(8);
      return watched.links - before;
    });
    assert.equal(seenLater, 0, 'nor by a see-through bookcase');
    ok('first breaks and a see-through bookcase compile no shader in the middle of play');

    await b.evaluate(() => { watched.knocks.length = 0; });
    const respawned = await b.evaluate(() => {
      const o = __gameTest.S.objects.find((x) => x.broken);
      watched.socket.dispatchEvent(new MessageEvent('message', { data: JSON.stringify({ t: 'respawn', id: o.id }) }));
      return { broken: o.broken, whole: o.hp === o.hpMax, knocks: watched.knocks.length };
    });
    assert.deepEqual(respawned, { broken: false, whole: true, knocks: 0 });
    ok('a repaired object is whole again without a blow being shown');

    // Positions of a colleague walking at an even 420 a second, ten times a second as the server sends them.
    const pace = await b.evaluate(async (id) => {
      const p = __gameTest.S.players.get(id), speeds = [], y = Math.round(p.y);
      let x = Math.round(p.x), lastX = p.x, last = performance.now(), on = true;
      const say = () => watched.socket.dispatchEvent(new MessageEvent('message', { data: JSON.stringify({ t: 'ps', l: [[id, x += 42, y, 1]] }) }));
      const look = (now) => { if (now - last > 4) { speeds.push((p.x - lastX) / (now - last) * 1000); lastX = p.x; last = now; } if (on) requestAnimationFrame(look); };
      const timer = setInterval(say, 100);
      requestAnimationFrame(look);
      await new Promise((done) => setTimeout(done, 2500));
      on = false; clearInterval(timer);
      await new Promise((done) => setTimeout(done, 400));
      const steady = speeds.slice(Math.floor(speeds.length * 0.2)).sort((m, n) => m - n), at = (q) => Math.round(steady[Math.floor(q * steady.length)]);
      return { slow: at(0.1), usual: at(0.5), fast: at(0.9), short: Math.abs(p.x - x) };
    }, own.id);
    assert.ok(pace.slow > 250 && pace.fast < 600, `another player walks evenly, without surging at every update (${JSON.stringify(pace)})`);
    assert.ok(pace.short < 1, 'and ends where the server says');
    ok(`another player's even walk looks even (${pace.slow} to ${pace.fast} for 420) and ends in the right place`);

    // Corrections, as the server words them, while B walks for real.
    await b.evaluate(() => { watched.sent.length = 0; });
    await b.keyboard.down('w');
    await b.waitForFunction(() => watched.sent.filter((m) => m.t === 'move').length >= 5);
    await b.keyboard.up('w');
    await b.waitForTimeout(RTT * 2);
    const moved = await b.evaluate(() => {
      const me = watched.me(), start = { x: me.x, y: me.y }, steps = watched.sent.filter((m) => m.t === 'move').slice(-4);
      const answer = (m) => watched.socket.dispatchEvent(new MessageEvent('message', { data: JSON.stringify({ t: 'position', id: __gameTest.S.me, ...m }) }));
      const at = () => Math.round((me.y - start.y) * 10) / 10;
      answer({ x: steps[0].x, y: steps[0].y + 6, fx: steps[0].x, fy: steps[0].y });
      const first = at(); // the step is far behind us by now: we shift by 6, we do not go back to it
      answer({ x: steps[1].x, y: steps[1].y + 6, fx: steps[1].x, fy: steps[1].y });
      const second = at(); // the same offence answered twice before we knew of it: already shifted
      answer({ x: 700, y: 700 });
      return { behind: steps[0].y - steps[3].y, first, second, teleport: { x: me.x, y: me.y } };
    });
    assert.ok(moved.behind > 15, 'the corrected step is well behind the player');
    assert.deepEqual([moved.first, moved.second], [6, 6], 'a correction shifts the player by the difference, once');
    assert.deepEqual(moved.teleport, { x: 700, y: 700 }, 'a place the server chose is taken as it is');
    ok('a late correction of one step does not pull the player back to it; a teleport still does');
    assert.deepEqual([...a.failures, ...b.failures], []);
    console.log(`All ${passed} impact checks passed. Software WebGL: positions and order, not frame rates.`);
  } finally {
    await browser.close();
    line.close();
    await app.stop();
  }
}
main().catch((e) => { console.error(e); process.exitCode = 1; });
