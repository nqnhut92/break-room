# 0012 — Run production as one self-hosted container

- Status: Accepted
- Recorded: 2026-12-25
- Supersedes / superseded by: none

## Context

Production ran on Vercel Functions with a hosted Redis and a hosted Postgres. That setup closes every WebSocket after at most 5 minutes, needs an outside scheduler for the maintenance job, and needs a periodic call so the free Redis is not deleted for inactivity. The game has few players, so it does not need several instances or a region close to every player.

## Decision

Production is one `server.js` process in a container, with Redis and Postgres on the same host, reached through a Cloudflare Tunnel. No port is open to the internet.

- CI tests every push to `main` and uploads a bundle; the host polls for it, builds the image, checks `/healthz` locally and keeps the previous image for a rollback.
- The server runs maintenance itself every 5 minutes.
- Client addresses come from `CF-Connecting-IP` only (`TRUST_PROXY=cloudflare`).
- Redis stays, although one process could use memory, so a deploy or restart keeps rooms, scores in the queue and sign-ins.

The Vercel entry points (`api/`, `vercel.json`) still work and stay in the repository.

## Alternatives

- Stay on Vercel: no host to look after, but keeps the connection limit and three outside services.
- A rented server: does not depend on one machine at one site, but adds a monthly cost.
- The memory store without Redis: simpler, but every deploy would reset rooms and sign everybody out.

## Consequences

- Connections are no longer cut every 5 minutes, and there is no scheduler or keep-alive call to maintain.
- The game is down whenever the host sleeps, restarts or loses its network. During the first day the host went to sleep for under a minute twice; the tunnel reconnected by itself.
- A deploy restarts the only process, so players reconnect once.
- `server.js` sends its own response headers, which Vercel did not. `Referrer-Policy: no-referrer` broke Google sign-in this way and is now `same-origin`; `test/account-ui.cjs` covers it with the real server.
- Revisit if the game needs more than one process, or if host downtime becomes a problem for players.

## References

- Code: `Containerfile`, `.github/workflows/ci.yml`, `server.js`, `lib/config.js`, `lib/realtime.js` (`clientIp`).
- Host side: deploy script and settings in the private repository `local-shared-infra`.
- Guide: [Deployment — self-hosting with a container](../DEPLOYMENT.md#self-hosting-with-a-container).
- Related: [0001](0001-shared-state.md), [0006](0006-account-identity.md), [0008](0008-daily-scores-and-chat.md).
- Tests: `node test/smoke.js`, `npm run test:redis`, `npm run test:account-ui`.
