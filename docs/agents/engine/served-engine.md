# The served engine: its health and its stop (#975)

How to ask `npm run serve` whether it answers, and what SIGTERM or Ctrl+C does to it.

- **Two processes**: `npm run serve` is a light guard (`packages/engine/domains/machine/engine-guard.js`) and the engine,
  its child (`packages/engine/bin/engine-server.js`). Signal the guard, never the child.
- **Health**: `GET http://127.0.0.1:17300/health` (the port plus 10000, `--health-port` for another; any free one when it
  is taken, and the start prints it). Loopback only, no token. 200 when the engine answers, 503 when not, with
  `{ answering, since, starting, work, waiting }`: names and times only. It answers while the engine's thread is held.
- **Stop**: SIGTERM or Ctrl+C asks for the orderly stop (3 s at most). After 6 s the guard ends the engine and every
  process under it, so all is over within 10 s; the next start opens the workspace and recovers the runs. On Windows
  only Ctrl+C does this: any other signal ends the guard at once, and the engine then stops by itself.
- What a stall leaves: [engine-thread.md](engine-thread.md).
