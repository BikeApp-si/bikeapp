// Run before Bike starts: the app's own database role (freewheel_app: no superuser, no way past row security), made if
// it isn't there and given FREEWHEEL_APP_DATABASE_URL's password. The owner (FREEWHEEL_DATABASE_URL) needs CREATEROLE,
// and on Postgres 16 must have made the role itself (or hold ADMIN on it).
// Usage, in the image: node --import tsx scripts/app-login.ts
import { connect } from "../src/db.ts";
import { APP_ROLE, appRoleSql } from "../src/tables/security.ts";

const ownerUrl = process.env.FREEWHEEL_DATABASE_URL;
const appUrl = process.env.FREEWHEEL_APP_DATABASE_URL;
if (!ownerUrl || !appUrl) throw new Error("Set FREEWHEEL_DATABASE_URL and FREEWHEEL_APP_DATABASE_URL.");
const app = new URL(appUrl);
const password = decodeURIComponent(app.password);
if (decodeURIComponent(app.username) !== APP_ROLE) throw new Error(`FREEWHEEL_APP_DATABASE_URL must sign in as ${APP_ROLE}.`);
if (!password) throw new Error("FREEWHEEL_APP_DATABASE_URL needs the app's password.");

const sql = connect(ownerUrl);
try {
  await sql.unsafe(appRoleSql);
  // ALTER ROLE takes no parameters: the password goes in as a literal Postgres quotes itself.
  const [quoted] = await sql<{ q: string }[]>`select quote_literal(${password}) as q`;
  await sql.unsafe(`alter role ${APP_ROLE} with login password ${quoted!.q}`);
  console.log(`The app's database role ${APP_ROLE} is ready.`);
} finally {
  await sql.end();
}
