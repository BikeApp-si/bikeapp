# Contributing to Bike

Thank you for helping. Issues are welcome for bugs, questions and ideas. Pull requests are welcome too.

## Before your first pull request: the CLA

Every contributor signs Bike's [Contributor License Agreement](CLA.md) once. You don't need to do anything in advance:
on your first pull request a bot comments with a link, and you sign by signing in with GitHub. The pull request's
`license/cla` check turns green when everyone who made a commit in it has signed.

Why: Bike is Apache-2.0 for the open core and the Bike Enterprise License for the hosted edition (`src/hosted/`). The
CLA lets us offer your contribution under both, and under later versions of them. You keep the copyright in what you
wrote. We can only take code from a pull request once its CLA check is green. A bug report with no code needs no CLA.

If you contribute for your employer, check that they agree. If they'd rather sign for everyone at once, write to
uk@bikeapp.si.

## How to work on it

```sh
docker compose up -d     # Postgres 17 on port 5433, for development and tests
pnpm install
pnpm typecheck && pnpm test
```

Keep changes small and readable, with tests. Every write goes through the kernel; screens use the shared components.
The rules Bike never trades away are in the README.

## Licences

- Everything outside `src/hosted/`: Apache License 2.0 (`LICENSE`).
- `src/hosted/`: Bike Enterprise License (`src/hosted/LICENSE`). Free to read, study, and run for development and
  testing; production use needs a Bike Enterprise subscription.
