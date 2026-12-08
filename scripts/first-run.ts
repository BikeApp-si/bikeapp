// First run on a company's own server: the company and its first admin (src/setup/first-run.ts). In the install folder:
//   docker compose exec bike node --import tsx scripts/first-run.ts --company "Acme Ltd" --name "Ana Ruiz" --email ana@acme.com --time-zone Asia/Kolkata
// Then the admin opens INSTANCE_URL and signs in with a code by email (or, with no mail relay, from Bike's log).
import { parseArgs } from "node:util";
import { connect } from "../src/db.ts";
import { firstRun, FirstRunError } from "../src/setup/first-run.ts";
import { instanceUrl } from "../src/web/host.ts";

const { values } = parseArgs({ options: { company: { type: "string" }, name: { type: "string" }, email: { type: "string" }, "time-zone": { type: "string" } } });
const url = process.env.FREEWHEEL_DATABASE_URL;
if (!url) throw new Error("Set FREEWHEEL_DATABASE_URL.");
const sql = connect(url);
try {
  const zone = values["time-zone"] ?? process.env.TZ ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
  await firstRun(sql, { company: values.company ?? "", name: values.name ?? "", email: values.email ?? "", timeZone: zone });
  console.log(`${values.company} is ready. ${values.name} signs in at ${instanceUrl()} with ${values.email}.`);
} catch (e) {
  if (!(e instanceof FirstRunError)) throw e;
  console.error(e.message);
  process.exitCode = 1;
} finally {
  await sql.end();
}
