import os from "node:os";
import path from "node:path";
// Where the flows run: Freewheel on its own port and its own database, reset and seeded before each run, never the
// dev service (3200) or the dev and test databases. E2E_SLOT (0 by default) gives a run its own port and database, so
// two runs can go at once: slot n serves on 3300 + 10n, its outbox on the port after, and uses freewheel_e2e_n.
export const SLOT = Number(process.env.E2E_SLOT ?? 0);
// E2E_PORT for a port of its own beside the slots' (the slot still names the database).
export const E2E_PORT = Number(process.env.E2E_PORT ?? 3300 + SLOT * 10);
export const E2E_MAIL_PORT = E2E_PORT + 1;
export const E2E_ROOT_HOST = `localhost:${E2E_PORT}`;
export const E2E_DB = SLOT ? `freewheel_e2e_${SLOT}` : "freewheel_e2e";
// The Postgres 17 of compose.yaml (port 5433); E2E_DATABASE_SERVER for another.
const SERVER = process.env.E2E_DATABASE_SERVER ?? "postgres://freewheel:freewheel@localhost:5433";
export const E2E_DATABASE_URL = `${SERVER}/${E2E_DB}`;
export const E2E_ADMIN_URL = `${SERVER}/postgres`;

// E2E_AI=record for a recording run: a request with no recorded answer is asked of the real model once and its answer
// kept (start Playwright with the key loaded, e.g. node --env-file=.env). Otherwise recorded answers only.
const RECORD = process.env.E2E_AI === "record";

export const E2E_INBOUND_SECRET = "e2e-inbound-secret";

// What the service runs with: recorded AI answers only, so a flow never calls the real model; email kept in memory
// and read through the outbox port; the jobs run in the same process.
export const E2E_SERVER_ENV: Record<string, string> = {
  PORT: String(E2E_PORT),
  E2E_MAIL_PORT: String(E2E_MAIL_PORT),
  ROOT_HOST: E2E_ROOT_HOST,
  FREEWHEEL_DATABASE_URL: E2E_DATABASE_URL,
  EMAIL_PROVIDER: "memory",
  SESSION_SECRET: "e2e-only-session-secret",
  AI_PROVIDER: RECORD ? "record" : "fixtures",
  // Recording takes the key from the environment Playwright was started with.
  ...(RECORD ? {} : { ANTHROPIC_API_KEY: "" }),
  AI_MODEL_LARGE: "claude-sonnet-5-5",
  AI_MODEL_SMALL: "claude-haiku-5-5",
  // The flows sign up many companies; one trial link is listed for the trial flow.
  SIGNUP_ALLOWLIST: "*",
  SIGNUP_INVITES: "e2e-k7p2qx9m",
  // The flows fill the sign-up form faster than a person; the bot check's time is tested in signup.test.ts.
  SIGNUP_MIN_SECONDS: "0",
  GALLERY_DIR: "test/gallery",
  // Uploaded files on disk, in a folder of the run's own.
  FILES_DIR: path.join(os.tmpdir(), `freewheel-e2e-files-${SLOT}`),
  // Postmark's inbound webhook password, for the flows that post an email in (email-in.spec.ts).
  POSTMARK_INBOUND_SECRET: E2E_INBOUND_SECRET,
};
