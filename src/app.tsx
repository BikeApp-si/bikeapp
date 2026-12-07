// Freewheel's one service: every page, the kernel's ways in and the health check answer here. Pages are drawn on the
// server with Hono's JSX as a template language; nothing renders in the browser.
import { Hono } from "hono";
import type { Child } from "hono/jsx";
import type postgres from "postgres";
import { mcpRoute } from "./mcp/http.ts";

export function Page({ title, children }: { title: string; children?: Child }) {
  return (
    <html lang="en">
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <title>{title}</title>
      </head>
      <body>{children}</body>
    </html>
  );
}

// sql: the database, for everything past the health check; rootHost: the address companies are under (bikeapp.si,
// or localhost in development); now: the clock, for tests.
// readSql: the database's read-only copy, for agents' and reports' reads (F7).
export type AppOptions = { sql?: postgres.Sql; readSql?: postgres.Sql; rootHost?: string; now?: () => Date };

export function createApp(opts: AppOptions = {}) {
  const app = new Hono();
  app.get("/healthz", (c) => c.json({ ok: true }));
  if (opts.sql) {
    app.post("/mcp", mcpRoute(opts.sql, { rootHost: opts.rootHost ?? "localhost", ...(opts.readSql ? { read: opts.readSql } : {}), ...(opts.now ? { now: opts.now } : {}) }));
    app.on(["GET", "DELETE"], "/mcp", (c) => c.body(null, 405, { Allow: "POST" }));
  }
  return app;
}
