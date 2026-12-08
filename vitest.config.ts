import os from "node:os";
import path from "node:path";
import { configDefaults, defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // The database tests use Postgres 17 from compose.yaml (or CI's); each makes its own company schemas.
    // Emails are kept in memory; sign-in codes are keyed with a test secret; no virus scanner unless a test starts one.
    env: {
      FREEWHEEL_TEST_DATABASE_URL: process.env.FREEWHEEL_TEST_DATABASE_URL ?? "postgres://freewheel:freewheel@localhost:5433/freewheel_test",
      EMAIL_PROVIDER: "memory",
      SESSION_SECRET: "test-only-session-secret",
      // Uploaded files' bytes, on disk in a folder of the system's own (files/storage.ts).
      FILES_DIR: path.join(os.tmpdir(), "freewheel-test-files"),
    },
    fileParallelism: false,
    // e2e/ holds the Playwright flows (pnpm e2e).
    exclude: [...configDefaults.exclude, "e2e/**"],
    globalSetup: ["test/global-setup.ts"],
  },
});
