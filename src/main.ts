// Starts Freewheel on PORT (3200 by default, so it runs beside Bike 1 on 3000): the open Bike's pages.
import { serve } from "@hono/node-server";
import { createApp } from "./app.tsx";
import { connect } from "./db.ts";
import { ensureKernel } from "./kernel/company.ts";
import { ensureDirectory } from "./kernel/directory.ts";
import { startWorker } from "./jobs/worker.ts";
import { Live } from "./live.ts";

// FREEWHEEL_DATABASE_URL: the company data; FREEWHEEL_READ_DATABASE_URL: its read-only copy, when there is one;
// ROOT_HOST: the address companies are under (localhost:3200 in development); SESSION_SECRET keys sign-in codes;
// EMAIL_API_KEY sends email (Postmark); REPLY_SIGNING_KEY and POSTMARK_INBOUND_SECRET take replies to it.
export async function start(extra: Pick<Parameters<typeof createApp>[0] & object, "hosted"> = {}) {
  const port = Number(process.env.PORT ?? 3200);
  const url = process.env.FREEWHEEL_DATABASE_URL;
  const readUrl = process.env.FREEWHEEL_READ_DATABASE_URL;
  const sql = url ? connect(url) : undefined;
  // Every company's own tables brought up to this kernel before the first page is served (a new version adds tables or
  // columns); the hourly job does the same.
  if (sql) {
    await ensureDirectory(sql);
    for (const { address } of await sql.unsafe<{ address: string }[]>(`select address from bike.companies`)) await ensureKernel(sql, address).catch((e) => console.error(`Company ${address}:`, e));
  }
  // The jobs run beside the pages unless WORKER=off (a second web process).
  if (sql && process.env.WORKER !== "off") startWorker(sql);
  const live = sql ? new Live(sql) : undefined;
  await live?.start();
  const app = createApp({
    ...(sql ? { sql } : {}),
    ...(readUrl ? { readSql: connect(readUrl) } : {}),
    ...(live ? { live } : {}),
    ...extra,
    rootHost: process.env.ROOT_HOST ?? `localhost:${port}`,
    production: process.env.NODE_ENV === "production",
  });
  serve({ fetch: app.fetch, port }, () => console.log(`Freewheel on http://localhost:${port}`));
}

if (import.meta.url === `file://${process.argv[1]}`) await start();
