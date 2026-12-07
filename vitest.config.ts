import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // The database tests use Postgres 17 from compose.yaml (or CI's); each makes its own company schemas.
    // Emails are kept in memory; sign-in codes are keyed with a test secret.
    env: {
      FREEWHEEL_TEST_DATABASE_URL: process.env.FREEWHEEL_TEST_DATABASE_URL ?? "postgres://freewheel:freewheel@localhost:5433/freewheel_test",
      EMAIL_PROVIDER: "memory",
      SESSION_SECRET: "test-only-session-secret",
    },
    fileParallelism: false,
    globalSetup: ["test/global-setup.ts"],
  },
});
