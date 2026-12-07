import { asApp } from "../../../test/app-role.ts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { contractsFile } from "../../../test/fixtures.ts";
import { createApp } from "../../app.tsx";
import { freshCompany, resetAuth } from "../../auth/test-helpers.ts";
import { connect } from "../../db.ts";
import { installApp } from "../../kernel/company.ts";
import { schemaFor } from "../../tables/apply.ts";
import { Browser, ROOT } from "../test-browser.ts";

// The Ontology page's AI parts through the service (F16): the Company rules tab for admins (its chat and the rules
// beside it; a message is kept and Bike's reply works as a job), Regenerate, and the Data tab's Filter menu box for
// filters in plain words, which refuses an empty request in plain words. Bike's answers themselves are tested in
// src/chat/company-rules.test.ts and src/filters/words.replay.test.ts.
const sql = connect(process.env.FREEWHEEL_TEST_DATABASE_URL!);
afterAll(() => sql.end());
const app = createApp({ ...asApp(sql), rootHost: ROOT });
const KRISHNA = "00000000-0000-4000-8000-0000000000e3";
let address = "";
const host = () => `${address}.${ROOT}`;
let b: Browser;
let k: Browser;

beforeAll(async () => {
  await resetAuth(sql, "trules");
  const co = await freshCompany(sql, "trules", "wade@fernwood.dev");
  address = co.address;
  await sql.unsafe(`insert into "${schemaFor(address)}".people (id, name, email) values ($1, 'Krishna', 'krishna@fernwood.dev')`, [KRISHNA]);
  await installApp(sql, address, { key: "contracts", id: "contracts", file: contractsFile([co.personId]) }, co.personId);
  b = new Browser(app, "10.34.0.1");
  await b.signIn(address, "wade@fernwood.dev");
  k = new Browser(app, "10.34.0.2");
  await k.signIn(address, "krishna@fernwood.dev");
});

describe("the Company rules tab", () => {
  it("is admins' only, and starts with examples and the rules beside the chat", async () => {
    const page = await b.go(host(), "/ontology?tab=rules");
    expect(page.status).toBe(200);
    expect(page.html).toContain("What should every app follow?");
    expect(page.html).toContain("No company rules yet");
    expect(page.html).toContain("Anything over $10,000 needs Lena&#39;s approval");
    expect((await k.go(host(), "/ontology?tab=rules")).status).toBe(404);
    expect((await k.part(address, "/ontology/rules/say", { text: "Hi" })).status).toBe(404);
  });

  it("keeps a message and shows Bike working on it, and says plainly when there is none", async () => {
    const empty = await b.part(address, "/ontology/rules/say", { text: " " });
    expect(decodeURIComponent(empty.location!)).toContain("Type a message first.");
    const sent = await b.part(address, "/ontology/rules/say", { text: "Every expense needs a receipt" });
    expect(sent.location).toBe("/ontology?tab=rules");
    const page = await b.go(host(), "/ontology?tab=rules");
    expect(page.html).toContain("Every expense needs a receipt");
    expect(page.html).toContain('hx-trigger="every 1s"');
    const [job] = await sql.unsafe(`select kind from "${schemaFor(address)}".jobs where kind = 'company-rules'`);
    expect(job).toBeTruthy();
  });

  it("refuses to apply a preview that isn't there", async () => {
    const out = await b.part(address, "/ontology/rules/apply?chat=x&plan=y", {});
    expect(decodeURIComponent(out.location!)).toContain("error=");
  });
});

describe("the Ontology's Regenerate", () => {
  it("queues the Ontology to be written again", async () => {
    const page = await b.go(host(), "/ontology");
    expect(page.html).toContain("Regenerate");
    expect(page.html).toContain("Company rules");
    expect((await b.part(address, "/ontology/regenerate", {})).location).toBe("/ontology");
    const jobs = await sql.unsafe(`select 1 from "${schemaFor(address)}".jobs where kind = 'ontology'`);
    expect(jobs).toHaveLength(1);
  });
});

describe("filters in plain words on the Data tab", () => {
  it("has the box in the Filter menu, and says plainly what an empty request needs", async () => {
    const page = await b.go(host(), "/a/contracts?sheet=contracts");
    expect(page.html).toContain('aria-label="Describe the rows"');
    const out = await b.go(host(), "/a/contracts/filter-words?sheet=contracts&words=");
    expect(out.status).toBe(303);
    const back = await b.go(host(), out.location!);
    expect(back.html).toContain("Describe the rows you want to see.");
  });
});
