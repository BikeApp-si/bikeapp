// Once before the tests: the app's own role, with a test-only login, so tests can run the service as it runs.
import postgres from "postgres";
import { APP_ROLE, appRoleSql } from "../src/tables/security.ts";

export default async function setup() {
  const owner = postgres(process.env.FREEWHEEL_TEST_DATABASE_URL ?? "postgres://freewheel:freewheel@localhost:5433/freewheel_test", { onnotice: () => {} });
  try {
    await owner.unsafe(appRoleSql);
    await owner.unsafe(`alter role ${APP_ROLE} login password '${APP_ROLE}'`);
  } finally {
    await owner.end();
  }
}
