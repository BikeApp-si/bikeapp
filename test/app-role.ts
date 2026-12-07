// The app's own database role in tests: the setup makes it (no login), and the test run lets it sign in with a
// test-only password (test/global-setup.ts), so the service can work exactly as it runs, under row security.
import type postgres from "postgres";
import { APP_ROLE } from "../src/tables/security.ts";
import { connect } from "../src/db.ts";

export function appUrl(): string {
  const url = new URL(process.env.FREEWHEEL_TEST_DATABASE_URL!);
  url.username = APP_ROLE;
  url.password = APP_ROLE;
  return url.toString();
}

export async function appConnection(owner: postgres.Sql): Promise<postgres.Sql> {
  await owner.unsafe(`alter role ${APP_ROLE} login password '${APP_ROLE}'`);
  return connect(appUrl());
}

// The service's two connections for createApp: the app's role for its requests, the test's own (the owner) for
// building tables. A page that forgets to name its company then shows nothing, and its test fails.
const apps = new WeakMap<postgres.Sql, postgres.Sql>();
export function asApp(owner: postgres.Sql): { sql: postgres.Sql; owner: postgres.Sql } {
  let sql = apps.get(owner);
  if (!sql) apps.set(owner, (sql = connect(appUrl(), { idle_timeout: 1 })));
  return { sql, owner };
}
