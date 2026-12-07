// Starts Freewheel on PORT (3200 by default, so it runs beside Bike 1 on 3000).
import { serve } from "@hono/node-server";
import { createApp } from "./app.tsx";
import { connect } from "./db.ts";

// FREEWHEEL_DATABASE_URL: the company data; FREEWHEEL_READ_DATABASE_URL: its read-only copy, when there is one;
// ROOT_HOST: the address companies are under (localhost in development).
const port = Number(process.env.PORT ?? 3200);
const url = process.env.FREEWHEEL_DATABASE_URL;
const readUrl = process.env.FREEWHEEL_READ_DATABASE_URL;
const app = createApp({ ...(url ? { sql: connect(url) } : {}), ...(readUrl ? { readSql: connect(readUrl) } : {}), rootHost: process.env.ROOT_HOST ?? "localhost" });
serve({ fetch: app.fetch, port }, () => console.log(`Freewheel on http://localhost:${port}`));
