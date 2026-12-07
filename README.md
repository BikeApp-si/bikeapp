# Bike, the new core (work in progress)

This branch is Bike's new core, built from zero beside the Bike on `main`. It becomes `main` when the hosted Bike
switches over to it; until then, use the release on `main`.

The AI proposes, Bike checks: every change, from a person or an agent, goes through one kernel that checks it,
records it and can undo it.

- One Node service (Hono), pages drawn on the server, Postgres 17 with a schema per company and real tables per sheet.
- `docker compose up -d` starts Postgres 17 on port 5433; `pnpm install`, then `pnpm test` and `pnpm typecheck`.

Licensed under Apache-2.0 (see `LICENSE`). Bike takes issues, not pull requests, for now.
