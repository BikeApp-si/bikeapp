// Starts Freewheel on PORT (3200 by default, so it runs beside Bike 1 on 3000): the open Bike's pages.
import { serve } from "@hono/node-server";
import { createApp } from "./app.tsx";
import { connect } from "./db.ts";
import { guard, withOwner } from "./tenancy.ts";
import { ensureKernel } from "./kernel/company.ts";
import { ensureDirectory } from "./kernel/directory.ts";
import { startWorker } from "./jobs/worker.ts";
import { Live } from "./live.ts";
import { instanceUrl, singleMode } from "./web/host.ts";
// F16 · AI steps
import { registerAiSteps } from "./ai-step/run.ts";
// F16 · reply reader
import { replyReaderFor } from "./ai/reply-reader.ts";
import { emailInReaderFor } from "./ai-step/read-email-in.ts";
// F16 · company rules and the Ontology
import { registerCompanyRules } from "./chat/company-rules.ts";
import { registerChatJobs } from "./chat/jobs.ts";
import { registerOntology } from "./ai/ontology.ts";

// FREEWHEEL_DATABASE_URL: the company data, as its owner; FREEWHEEL_APP_DATABASE_URL: the same as the app's own role
// (freewheel_app, or FREEWHEEL_APP_ROLE), given its login by whoever runs the database; FREEWHEEL_READ_DATABASE_URL:
// its read-only copy, when there is one;
// ROOT_HOST: the address companies are under (localhost:3200 in development); SESSION_SECRET keys sign-in codes;
// EMAIL_API_KEY sends email (Postmark); REPLY_SIGNING_KEY and POSTMARK_INBOUND_SECRET take replies to it.
export async function start(extra: Pick<Parameters<typeof createApp>[0] & object, "hosted"> = {}) {
  const port = Number(process.env.PORT ?? 3200);
  const url = process.env.FREEWHEEL_DATABASE_URL;
  const appUrl = process.env.FREEWHEEL_APP_DATABASE_URL;
  const readUrl = process.env.FREEWHEEL_READ_DATABASE_URL;
  // Two connections (tenancy.ts): the owner builds and changes tables; the app's own role, under row security, does
  // everything else. Without FREEWHEEL_APP_DATABASE_URL the owner does both (development).
  const owner = url ? guard(connect(url)) : undefined;
  const sql = owner && appUrl ? withOwner(guard(connect(appUrl)), owner) : owner;
  // Every company's own tables brought up to this kernel before the first page is served (a new version adds tables or
  // columns); the hourly job does the same.
  if (owner) {
    await ensureDirectory(owner);
    for (const { address } of await owner.unsafe<{ address: string }[]>(`select address from bike.companies`)) await ensureKernel(owner, address).catch((e) => console.error(`Company ${address}:`, e));
  }
  // F16 · the chat: plans, Create, imports, builds and reports.
  if (sql) registerChatJobs(sql);
  // F16 · AI steps: the runner for the "ai-step" jobs rules queue.
  if (sql) registerAiSteps(sql);
  // F16 · company rules and the Ontology: the runners for the Company rules chat and for writing the Ontology again.
  if (sql) {
    registerCompanyRules(sql);
    registerOntology(sql);
  }
  // The jobs run beside the pages unless WORKER=off (a second web process).
  if (sql && process.env.WORKER !== "off") startWorker(sql);
  const live = sql ? new Live(sql) : undefined;
  await live?.start();
  const app = createApp({
    ...(sql ? { sql } : {}),
    ...(owner && owner !== sql ? { owner } : {}),
    ...(readUrl ? { readSql: connect(readUrl) } : {}),
    ...(live ? { live } : {}),
    // F16 · reply reader: email replies read by the AI (NO_READER without a database).
    ...(sql ? { reader: replyReaderFor(sql) } : {}),
    // H2 · email in: an email to an app's address read into a proposed row by the AI.
    ...(sql ? { emailReader: emailInReaderFor(sql) } : {}),
    ...extra,
    // On a company's own server (BIKE_MODE=single), INSTANCE_URL's address; there are no subdomains.
    rootHost: singleMode() ? new URL(instanceUrl()).host : (process.env.ROOT_HOST ?? `localhost:${port}`),
    production: process.env.NODE_ENV === "production",
  });
  serve({ fetch: app.fetch, port }, () => console.log(`Freewheel on http://localhost:${port}`));
}

if (import.meta.url === `file://${process.argv[1]}`) await start();
