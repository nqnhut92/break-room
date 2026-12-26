# AGENTS.md

## 1. Project Overview & Stack

- **Purpose:** Multiplayer 3D office-smashing web game where players join shared rooms (`BR-1`, `BR-2`), smash furniture, battle bosses/mini-bosses (VKL, TML, DMM, Prof. K) and moles, and compete on daily room damage boards.
- **Stack:**
  - **Runtime & Server:** Node.js 20+ (`server.js`), WebSocket (`ws`), Vercel Serverless Functions (`api/`).
  - **Frontend:** Vanilla JavaScript, HTML/CSS, Three.js (`public/scene3d.js` and the `public/*3d.js` modules it is made of, `public/game.js`, `public/viewport.js`), Lucide icons, PWA/Home Screen support.
  - **State & Persistence:** In-memory store (`lib/store-memory.js`) for single-process local runs; Redis (`ioredis`, `lib/store-redis.js`) for multi-instance/Vercel pub/sub & room state; optional PostgreSQL (`pg`, `migrations/*.sql`) + Auth.js (`@auth/core`) for Google login, per-room characters, 24h chat history, and daily scoreboards.
  - **Testing:** Node.js built-in test runner (`node --test` via `scripts/test.js`), Playwright (`test/*.cjs`) for browser/mobile/renderer checks, podman/docker scripts for Redis and Postgres suites.
- **Docs Map:**
  - [Documentation index](docs/README.md) — full topic & language availability table.
  - [Architecture](docs/ARCHITECTURE.md) — stores, pub/sub, room/boss lifecycle.
  - [Development](docs/DEVELOPMENT.md) — editing, test suites, code-built 3D rendering.
  - [Deployment](docs/DEPLOYMENT.md) — Vercel, self-hosted container (`Containerfile`, CI bundle), Redis, env vars, health checks.
  - [Gameplay](docs/GAMEPLAY.md), [Boss](docs/BOSS.md), [Mini-bosses](docs/MINIBOSSES.md), [Moles](docs/MOLES.md) — rules and mechanics.
  - [Mobile](docs/MOBILE.md) & [Performance](docs/PERFORMANCE.md) — viewport, touch controls, Home Screen gate, device checks.
  - [Identity](docs/IDENTITY.md) & [Scores](docs/SCORES.md) — Auth.js, daily scoreboard, Postgres migrations, maintenance.
  - [ADRs](docs/adr/README.md) — architecture decision records.

## 2. Essential Commands

- **Build:** `npm run build` (`node scripts/stamp-assets.js` — stamps asset/version metadata).
- **Run locally:** `npm start` (port `3000`) or `PORT=3111 node server.js` (`http://localhost:3111/?server=br-1`). Single-process RAM state resets on restart.
- **Test (Single):**
  - `npm run test:unit` — fast pure-rule/layout suites (`viewport`, `world`, `boss`, `snakes`, `duel`).
  - `node test/<suite>.js` — run one Node test suite (e.g., `node test/world.js`).
  - Browser / feature suites: `npm run test:renderer`, `npm run test:impact`, `npm run test:joystick`, `npm run test:install`, `npm run test:audio`, `npm run test:minimap`, `npm run test:office-ui`, `npm run test:account-ui`, `npm run test:settings`, `npm run test:orientation`, `npm run test:mobile-chat`, `npm run test:mobile-safe-area`, `npm run test:identity`, `npm run test:scores`.
- **Test (Full):**
  - `npm test` — runs gameplay suites in isolated processes (`TEST_JOBS=4` default; `TEST_JOBS=1` for serial debugging). Redis suites print `SKIP` if no Redis is reachable (`SKIP` is not a pass).
  - `npm run test:redis` — starts a throwaway podman/docker Redis container, runs the full suite (including `npm test`), and removes the container. Must pass with `All 45 checks passed` (or more) and no `SKIP`.
- **Lint / Format / Typecheck:** None configured in `package.json`. Run `npm run check:store` (`node scripts/check-store.js`) when changing store methods.

## 3. Hard Constraints & Guardrails

- **Never:**
  - Never bring back `EffectComposer` or a post-processing bloom pass without testing on affected hardware while moving with screenshots spaced over several seconds (intermittent black-rectangle flicker; see [ADR 0003](docs/adr/0003-direct-rendering.md)).
  - Never commit temporary `WORLD.spawn` changes in `lib/world.js`.
  - Never overlap same-height floor zones in `lib/world.js` (causes camera-motion z-fighting; keep regression in `test/world.js`).
  - Never add floating room-name signs (room names are layout metadata only).
  - Never rotate the DOM with CSS for mobile orientation, derive canvas/HUD dimensions from `visualViewport` (use `visualViewport` only for the chat keyboard inset), or allow page zoom (`touch-action: manipulation`, `user-scalable=no`, iOS gesture/dblclick cancellation in `public/viewport.js`).
  - Never put non-CC0 files into `public/assets/`, or remove license files / `README.md` credits.
  - Never attribute preferences, machine setup, or device ownership to an individual in shared project docs.
- **Always:**
  - Always run `npm run test:redis` once on final changes (not both `npm test` and `npm run test:redis` repeatedly) before finishing any change to `lib/`, shared test helpers, or `scripts/test.js`. Run relevant browser suites for UI-only changes, and link/content checks for docs-only changes.
  - Always keep the Home Screen gate active for phones and tablets (`navigator.webdriver` exempts Playwright; `test/install-card.cjs` tests with it disabled) and keep `#smashBtn` restricted to touch screens and pens.
  - Always synchronize existing English/Vietnamese doc pairs (`*.md` and `*.vi.md`) when changing shared content, and record significant architectural decisions in `docs/adr/` using its template and index.
- **Gotchas:**
  - Browsers may cache JS files; reload with cache bypassed after editing `public/`.
  - In `lib/world.js`, `rot` is where an object faces (`0` south/+y, `Math.PI / 2` east, `Math.PI` north, `-Math.PI / 2` west); models are built facing `+z`, so `rot: 0` faces the camera.
  - The portrait rotate prompt is owned by `public/viewport.js` from initial page load, independently of joining or connection state.

## 4. Code Style & Patterns

- Server and `lib/` use CommonJS (`'use strict';`); `public/` uses vanilla browser scripts without a bundler.
- All 3D furniture and characters are code-built in `public/furniture3d.js`, `public/office3d.js` and `public/characters3d.js`, with the helpers in `public/geometry3d.js` (no external model files): use `box()` for rounded furniture, `sbox()` for sharp walls/frames, and `ell()`, `pill()`, `cyl()` for round shapes; everything shares the material from `makeBodyMaterial()`, which must not be cloned (`clone()` drops its shader patch).
- Keep `lib/store-memory.js` and `lib/store-redis.js` API-compatible (`npm run check:store`).

## 5. Definition of Done

- Appropriate validation passes after the final edit: `npm run test:redis` (no `SKIP`) for `lib/` or test-runner changes; relevant `test:*.cjs` Playwright suites for UI changes; local link/anchor and content checks for docs-only changes.
- All affected `docs/` guides (and their `.vi.md` counterparts if they exist), `docs/README.md`, `README.md` / `README.vi.md` (if quick start, controls, links, or credits changed), and `docs/adr/` (for significant architectural changes) are updated in the same change.
- Report which files/docs were updated and exact commands/results observed.
- If the Nicholas Hub MCP is available, sync the repository architecture via `arch_document` after new commits (skip if unavailable).
