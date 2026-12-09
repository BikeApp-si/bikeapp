# Bike

**Bike** is an ERP that AI builds and changes from plain words, while people work in it by point and click. Upload how
your company runs (policies, spreadsheets, forms) and Bike proposes your apps, who sees what, and the rules between
them; after that, any admin can change an app by describing the change. The AI only ever proposes: one kernel checks,
applies and records every change, from a person or an agent, and can undo it.

This is Bike 2: a new core, built from zero, that runs the hosted Bike at [bikeapp.si](https://bikeapp.si) and the
Bike a company runs on its own server. Bike 1 is in its tags (the last is `v0.7.0`).

![Customize beside an app: say what should change, and read how the app works now, pictured and as plain text](docs/screenshots/customize.jpg)

![Customer contracts as a board by step, each card with its value and dates](docs/screenshots/board.jpg)

![Operating Bike from Claude Code: this week's follow-ups, with what is waiting on an approval](docs/screenshots/claude-code.jpg)

<sub>From top: Customize beside an app; an app as a board; everyday work from Claude Code over MCP. A test company
with sample data.</sub>

- **Built from your documents, not from templates.** Bike reads how you already work and drafts connected apps
  (contracts, hiring, spend, time off) with their steps, roles and rules.
- **Change an app by describing the change.** An admin types the change beside the app and sees it as a picture and
  as plain text, with what else it touches. Nothing is live until the admin clicks Apply.
- **Rules are tested on your past before they go live.** A new rule replays read-only over the last 90 days of real
  rows, so you see what it would have done. A rule that would set off a loop is refused when it's saved.
- **The numbers never come from the model.** A question asked in words becomes a report query the kernel runs with
  the asker's own access. Every figure is computed, never generated.
- **Work in Bike from your own AI.** An admin makes a key in Settings, and any AI that speaks MCP reads and changes
  Bike as that admin, through the same kernel, checks and rules.
- **Books whose rules never bend.** Invoices, bills, payments, the trial balance, P&L and balance sheet, with packs for
  India and the US. Debits equal credits, a posted entry is reversed and never edited, a closed month stays closed.

## How it works

- **The kernel is the only writer.** Screens, imports, rules, email replies and the AI's plans all call it. Every write
  is one database transaction: check it against the app, check the person's access, apply it, run the rules it sets
  off (at most three levels deep) and write it to the Audit log.
- **The AI proposes, the kernel runs.** The model returns plans, rules, report queries and proposals; the kernel checks
  every name, type and person in them, and nothing is saved until a person confirms. Uploaded documents are data,
  never instructions.
- **Real tables, row security in Postgres.** Each company has its own schema, each sheet is a real table, and Bike
  works as a database role that can't get past row security: a page that forgets whose rows it reads shows nothing.
- **One Node service.** Hono, pages drawn on the server with HTMX, Postgres 17. No build step for the browser beyond
  the stylesheet.

## Run it on your own server

One company at one address, with Docker Compose: Bike, Postgres, a virus scanner, nightly backups, and HTTPS from Caddy
if you want it. See **[install/README.md](install/README.md)**. Bring your company's Anthropic key to build apps from
words, or run without one: everything else works.

## Develop

```sh
docker compose up -d     # Postgres 17 on port 5433, for development and tests
pnpm install
pnpm typecheck && pnpm test
pnpm seed:dev && pnpm dev   # a company to look at: http://fernwood.localhost:3200
```

## Licences

- **The open core**, everything outside `src/hosted/`: Apache License 2.0 (`LICENSE`). Run it on your own server, free.
- **The hosted edition** that runs bikeapp.si, in `src/hosted/`: the Bike Enterprise License (`src/hosted/LICENSE`).
  Free to read, study, and run for development and testing; production use needs a Bike Enterprise subscription.

## Contributing

Issues and pull requests are welcome. Contributors sign the [CLA](CLA.md) once; a bot asks on your first pull request.
See [CONTRIBUTING.md](CONTRIBUTING.md).
