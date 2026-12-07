import { existsSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { defineConfig } from "@playwright/test";
import { E2E_ROOT_HOST, E2E_SERVER_ENV, SLOT } from "./e2e/env.ts";

// Bike's flows in a browser (`pnpm e2e`), ported from Bike 1's tests/e2e with each test's name kept. The service runs
// on its own port and database (e2e/env.ts; E2E_SLOT for a second run at once): e2e/reset.ts drops, makes and seeds
// the database, then the service starts on it with the jobs running and emails kept in memory, read by the flows
// through the outbox port. The hosted service (the website, sign-up) when it is in this copy, else the open Bike.
const server = existsSync(path.join(import.meta.dirname, "e2e/hosted-server.ts")) ? "e2e/hosted-server.ts" : "e2e/server.ts";

export default defineConfig({
  testDir: "e2e",
  outputDir: path.join(os.tmpdir(), `freewheel-e2e-results-${SLOT}`),
  workers: 1,
  timeout: 60_000,
  ...(process.env.CI ? { retries: 1, expect: { timeout: 10_000 } } : {}),
  use: {
    headless: true,
    viewport: { width: 1440, height: 900 },
    trace: "retain-on-failure",
    launchOptions: { args: ["--disable-backgrounding-occluded-windows", "--disable-renderer-backgrounding", "--disable-background-timer-throttling"] },
  },
  webServer: {
    command: `tsx e2e/reset.ts && pnpm css && tsx ${server}`,
    url: `http://${E2E_ROOT_HOST}/healthz`,
    reuseExistingServer: false,
    timeout: 600_000,
    stdout: process.env.E2E_LOG ? "pipe" : "ignore",
    stderr: process.env.E2E_LOG ? "pipe" : "ignore",
    env: E2E_SERVER_ENV,
  },
});
