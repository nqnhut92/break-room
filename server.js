'use strict';

// Local server: serves public/ and the WebSocket at /api/ws, the same path the
// Vercel Function uses, so the client needs no environment-specific code.
// Without REDIS_URL the game state lives in this process's memory.

const http = require('http');
const { createHash } = require('crypto');
const { createIdentity } = require('./lib/identity');
const { createPersistence } = require('./lib/persistence');
const { maintenanceHandler } = require('./lib/maintenance-http');
const fs = require('fs');
const path = require('path');
const { createRealtime, HIT_RANGE, HIT_COOLDOWN_MS, RESET_COOLDOWN_MS, MANA, manaAt } = require('./lib/realtime');
const { createStoreFromEnv, renewAfterMsFromEnv, respawnMsFromEnv, limitsFromEnv, trustProxyFromEnv, bossOptsFromEnv } = require('./lib/config');
const { TYPES, ROOMS } = require('./lib/world');
const { createRoomList } = require('./lib/room-list');

const PORT = Number(process.env.PORT) || 3000;
const PUBLIC_DIR = path.join(__dirname, 'public');
const WS_PATH = '/api/ws';
const MAINTENANCE_EVERY_MS = 5 * 60 * 1000;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
};

// 200 only when everything this process was configured with answers. The result is shared for a moment, so polling the
// public URL cannot turn into database load.
function createHealthCheck(store, profiles) {
  const within = (p) => {
    let timer;
    return Promise.race([p, new Promise((_, no) => { timer = setTimeout(() => no(new Error('timeout')), 3000); })]).finally(() => clearTimeout(timer));
  };
  let at = 0, last = null;
  return () => {
    if (last && Date.now() - at < 2000) return last;
    at = Date.now();
    last = (async () => {
      const down = [];
      if (store?.sessionRedis) await within(store.sessionRedis.ping()).catch(() => down.push('redis'));
      if (profiles) await within(profiles.pool.query('SELECT 1')).catch(() => down.push('postgres'));
      return down;
    })();
    return last;
  };
}

function staticHandler(req, res, roomList, health) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  // Not 'no-referrer': browsers then send "Origin: null" with the sign-in form and the origin check refuses it.
  res.setHeader('Referrer-Policy', 'same-origin');

  let urlPath;
  try {
    urlPath = decodeURIComponent((req.url || '/').split('?')[0]);
  } catch (e) {
    res.writeHead(400).end('Bad request');
    return;
  }

  if (urlPath === '/api/rooms' && roomList) {
    roomList().then((rooms) => {
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify({ rooms, disabled: false }));
    });
    return;
  }
  if (urlPath === '/healthz') {
    health().then((down) => {
      res.writeHead(down.length ? 503 : 200, { 'Content-Type': 'text/plain', 'Cache-Control': 'no-store' });
      res.end(down.length ? 'down: ' + down.join(', ') : 'ok');
    });
    return;
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405).end('Method not allowed');
    return;
  }

  const rel = urlPath === '/' ? '/index.html' : urlPath;
  const filePath = path.normalize(path.join(PUBLIC_DIR, rel));
  if (filePath !== PUBLIC_DIR && !filePath.startsWith(PUBLIC_DIR + path.sep)) {
    res.writeHead(403).end('Forbidden');
    return;
  }

  fs.readFile(filePath, (err, data) => {
    if (err) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('Không tìm thấy trang này');
      return;
    }
    const ext = path.extname(filePath).toLowerCase();
    // no-cache means "ask first": with a validator an unchanged file costs a 304, not the whole file again
    const etag = '"' + createHash('sha1').update(data).digest('base64url') + '"';
    const known = String(req.headers['if-none-match'] || '').split(',').some((t) => t.trim().replace(/^W\//, '') === etag);
    res.writeHead(known ? 304 : 200, {
      ETag: etag,
      'Content-Type': MIME[ext] || 'application/octet-stream',
      // code and markup are always revalidated (a stale module next to a fresh one breaks the game); models and images can be cached
      'Cache-Control': ['.html', '.js', '.css'].includes(ext) ? 'no-cache' : 'public, max-age=3600',
    });
    res.end(known || req.method === 'HEAD' ? undefined : data);
  });
}

// Builds one self-contained server. Tests build several on one shared store to
// act like several Vercel instances.
function createApp({ store = createStoreFromEnv(), env = process.env, identity: suppliedIdentity, maintenanceEveryMs = 0, ...overrides } = {}) {
  const roomList = createRoomList(store, ROOMS);
  const identity = suppliedIdentity || createIdentity({ env, store });
  // Daily scores and chat history live in Postgres when DATABASE_URL is set; otherwise boards are live-only.
  const persistence = store ? createPersistence({ profiles: identity.profiles, store, env }) : null;
  if (identity.hooks && persistence) identity.hooks.rename = persistence.rename;
  const maintenance = maintenanceHandler({ persistence, env });
  // An always-on server drains the score queue and deletes expired data by itself; on Vercel a scheduler has to call
  // /api/maintenance. Safe next to such a call: the job is idempotent and takes per-room locks.
  const upkeep = maintenanceEveryMs > 0 && identity.profiles
    ? setInterval(() => persistence.maintain().then((r) => r.errors.forEach((e) => console.error('[maintenance]', e)), (e) => console.error('[maintenance]', e.message)), maintenanceEveryMs)
    : null;
  upkeep?.unref();
  const health = createHealthCheck(store, identity.profiles);
  const server = http.createServer((req, res) => {
    if ((req.url || '').split('?')[0] === '/api/maintenance') { maintenance(req, res).catch(() => res.writeHead(500).end()); return; }
    identity.http(req, res).then(handled => { if (!handled) staticHandler(req, res, roomList, health); }).catch(() => { res.writeHead(503).end('Service unavailable'); });
  });
  const rt = createRealtime({
    store,
    identity,
    scoreboard: persistence?.scoreboard,
    chat: persistence?.chat,
    respawnMs: respawnMsFromEnv(env),
    trustProxy: trustProxyFromEnv(env),
    renewAfterMs: renewAfterMsFromEnv(env),
    ...limitsFromEnv(env),
    ...bossOptsFromEnv(env),
    ...overrides,
  });
  rt.attach(server, { path: WS_PATH });
  return {
    server,
    identity,
    persistence,
    store,
    instanceId: rt.instanceId,
    start(port) {
      return new Promise((resolve) => server.listen(port, () => resolve(server.address().port)));
    },
    async stop() {
      clearInterval(upkeep);
      await rt.stop();
      await new Promise((resolve) => server.close(() => resolve()));
      if (store) await store.close();
      await identity.close();
    },
  };
}

let defaultApp = null;
const start = (port) => {
  defaultApp = createApp({ maintenanceEveryMs: MAINTENANCE_EVERY_MS });
  return defaultApp.start(port);
};
const stop = () => (defaultApp ? defaultApp.stop() : Promise.resolve());

if (require.main === module) {
  start(PORT).then((port) => {
    console.log('Office Rage Room đang chạy ở http://localhost:' + port);
    console.log('State phòng: ' + (process.env.REDIS_URL || process.env.KV_URL ? 'Redis' : 'RAM của tiến trình này'));
  });
  const shutdown = () => stop().then(() => process.exit(0));
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

module.exports = { createApp, start, stop, TYPES, HIT_RANGE, HIT_COOLDOWN_MS, RESET_COOLDOWN_MS, MANA, manaAt };
