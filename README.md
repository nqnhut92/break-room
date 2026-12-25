# Break Room

English · [Tiếng Việt](README.vi.md) · [Documentation](docs/README.md)

A multiplayer 3D office-smashing game built with Three.js. Smash furniture with colleagues, compete on the daily damage board, or team up against VKL, TML, and DMM, with Prof. K joining the fight against VKL every so often. IT replaces broken objects in 25–60 seconds depending on players and broken items; Call IT restores everything immediately.

![Current office panorama, rendered from the game](artifacts/map-ingame.png)

## Tech Stack

- **Server & Realtime:** Node.js 20+, WebSocket (`ws`), Vercel Serverless Functions (`api/`)
- **Frontend:** Vanilla JavaScript, Three.js, Lucide icons, PWA/Home Screen support
- **State & Storage:** In-memory store for single-process local runs; optional Redis (`ioredis`) for multi-instance/Vercel pub/sub; optional PostgreSQL (`pg`) + Auth.js (`@auth/core`) for Google login, room characters, 24h chat history, and daily scoreboards

## Prerequisites & Quick Start

Requires Node.js 20+ and a browser with WebGL.

```bash
git clone <repo-url>
cd break-room
npm install
npm start
```

Open `http://localhost:3000`. One local process needs no Redis or database (RAM state resets on restart). To configure Redis, PostgreSQL, or Google login locally, copy `.env.example` to `.env` and run `node --env-file=.env server.js`. Multiple instances and Vercel require Redis: see [Deployment](docs/DEPLOYMENT.md).

## Play Together

Everyone joins server **BR-1** (20 players) unless a `?server=br-2` link names the other one; the copy-link button shares your server. Enter a name and choose a role and appearance. Phones and tablets play from the Home Screen app (the page shows how to add it); use the joystick and rotate to landscape.

Optional Google login saves a separate character per room; guests remain available. With a database the board is a per-room daily ranking (resets 00:00 Vietnam time, no all-time board) and room chat keeps 24 hours; there is no long-term score history ([Identity](docs/IDENTITY.md) · [Scores](docs/SCORES.md)).

| Action | Controls |
| --- | --- |
| Move | WASD / arrows; joystick on touch screens |
| Smash | Hold Space; hold SMASH! on touch screens |
| Skill / ultimate | 1, 2, 3 / R; Skill / ULTI buttons |
| Call IT | I |
| Duel apology / accept drink | E / Q |
| Chat / emoji | Enter or `/` / Shift + 1…8 |
| Camera / mini map | Scroll, pinch, +/− / M |
| Full-room map | Hold Tab on desktop; click/tap mini map to toggle; × closes |

## Tests

```bash
npm run test:unit   # quick layout/rules checks
npm test
npm run test:redis
npm run test:scores   # daily scoreboard + chat history, disposable Postgres/Redis
```

`npm test` may skip Redis when `redis-server` is unavailable; a `SKIP` is not Redis validation. `test:redis` uses a temporary podman/docker Redis container for the full suite ([Development](docs/DEVELOPMENT.md)).

## Documentation

- [Documentation Index](docs/README.md) — full topic and language index.
- [Gameplay](docs/GAMEPLAY.md) — controls, mana, boss, map.
- [Boss](docs/BOSS.md) · [Mini-bosses](docs/MINIBOSSES.md) · [Moles](docs/MOLES.md) — VKL, TML, DMM, Prof. K, and mole rules.
- [Deployment and operations](docs/DEPLOYMENT.md) — self-hosted container, Vercel, Redis, env, health checks.
- [Architecture](docs/ARCHITECTURE.md) — store, pub/sub, lifecycle.
- [Development](docs/DEVELOPMENT.md) — code, tests, rendering.
- [Identity](docs/IDENTITY.md) · [Scores and chat history](docs/SCORES.md) — Google login, daily board, Postgres persistence.
- [Mobile](docs/MOBILE.md) · [Performance](docs/PERFORMANCE.md) — viewport, gestures, device verification.
- [ADR](docs/adr/README.md) — architecture decisions and their rationale.

## License and Credits

Code: [MIT](LICENSE). Floor textures: [ambientCG](https://ambientcg.com/), CC0 ([notice](public/assets/textures/License.txt)). Impact sounds: [Kenney](https://kenney.nl/assets/impact-sounds), CC0 ([notice](public/assets/audio/License.txt), [source](public/assets/audio/SOURCE.md)). Additional CC0 destruction recordings: Greg_Surr, Saladsounds and magnuswaker ([notice](public/assets/audio/Freesound-License.txt)). Three.js: MIT ([license](public/vendor/three-LICENSE.txt)). Icons: [Lucide](https://lucide.dev), ISC/MIT ([license](public/vendor/lucide-LICENSE.txt)). Furniture and characters are built in code.
