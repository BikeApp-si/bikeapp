import { asApp } from "../../../test/app-role.ts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { contractsFile } from "../../../test/fixtures.ts";
import { createApp } from "../../app.tsx";
import { freshCompany, resetAuth } from "../../auth/test-helpers.ts";
import { connect } from "../../db.ts";
import { installApp } from "../../kernel/company.ts";
import type { Change } from "../../kernel/customize/changes.ts";
import { proposeChange, sayInCustomize } from "../../kernel/customize/propose.ts";
import { write } from "../../kernel/write.ts";
import { schemaFor } from "../../tables/apply.ts";
import { Browser, ROOT } from "../test-browser.ts";

// Customize through the service (6b–6e): admins only; the app's chat beside how it works; a change waiting as a
// preview with what it changes and where; Apply runs it as one change set and the panel reads the new version.
const sql = connect(process.env.FREEWHEEL_TEST_DATABASE_URL!);
afterAll(() => sql.end());
const app = createApp({ ...asApp(sql), rootHost: ROOT });

let address = "";
let wade = "";
const KRISHNA = "00000000-0000-4000-8000-0000000000d2";
const host = () => `${address}.${ROOT}`;
const version = async () => (await sql.unsafe(`select version from "${schemaFor(address)}".apps where id = 'contracts'`))[0]!.version as number;
let b: Browser;

beforeAll(async () => {
  await resetAuth(sql, "tcust");
  const co = await freshCompany(sql, "tcust", "wade@fernwood.dev");
  address = co.address;
  wade = co.personId;
  await sql.unsafe(`insert into "${schemaFor(address)}".people (id, name, email) values ($1, 'Krishna', 'krishna@fernwood.dev')`, [KRISHNA]);
  await installApp(sql, address, { key: "contracts", id: "contracts", file: contractsFile([wade]) }, wade);
  await write(sql, { company: address, person: wade, way: "screen", today: "2026-12-07" }, [{ kind: "add", app: "contracts", sheet: "contracts", values: { customer: "Northwind", value: 3_840_000, owner: KRISHNA } }]);
  b = new Browser(app, "10.32.0.1");
  await b.signIn(address, "wade@fernwood.dev");
});

const legal: Change = {
  kind: "add_step",
  sheet: "contracts",
  after: "signed",
  step: { id: "legal_2", name: "Legal check", onlyWhen: { op: "gt", args: [{ col: "value" }, 5_000_000] } },
};

describe("Customize", () => {
  it("opens to the app's chat and how it works, and is there for admins only", async () => {
    const page = await b.go(host(), "/a/contracts/customize");
    expect(page.status).toBe(200);
    expect(page.html).toContain("What should change in Customer contracts?");
    expect(page.html).toContain("How Customer contracts works");
    expect(page.html).toMatch(/Version 1 · /);
    expect(page.html).toContain('aria-current="page"');
    const data = await b.go(host(), "/a/contracts");
    expect(data.html).toContain('href="/a/contracts/customize"');
    expect(data.html).toContain(`aria-label="Add a column to Contracts"`);

    const k = new Browser(app, "10.32.0.2");
    await k.signIn(address, "krishna@fernwood.dev");
    expect((await k.go(host(), "/a/contracts/customize")).status).toBe(404);
    expect((await k.go(host(), "/a/contracts")).html).not.toContain("/a/contracts/customize");
  });

  it("keeps what the admin writes in the app's chat", async () => {
    const sent = await b.go(host(), "/a/contracts/customize/say", { text: "Big contracts need a legal check" });
    expect(sent.status).toBe(303);
    expect((await b.go(host(), "/a/contracts/customize")).html).toContain("Big contracts need a legal check");
  });

  it("6c: shows a waiting change as a preview, with the text as it will read; nothing is live yet", async () => {
    const w = { company: address, person: wade };
    await sql.begin(async (tx) => {
      const { chatId } = await sayInCustomize(tx, w, "contracts", "Contracts over $50,000 need a legal check after Signed.");
      await proposeChange(tx, w, chatId, { kind: "customize", app: "contracts", basedOn: 1, title: "Legal check step", reply: "Here's what changes. The text on the right shows how it will read. Nothing is live until you apply.", changes: [legal], words: [{ explain: "A Legal check step between Signed and Active, for contracts over $50,000", where: "Steps" }] });
    });
    const page = await b.go(host(), "/a/contracts/customize");
    expect(page.html).toContain("A Legal check step between Signed and Active, for contracts over $50,000");
    expect(page.html).toContain("Apply 1 change");
    expect(page.html).toContain("Change something");
    expect(page.html).toContain("Preview of version 2");
    expect(page.html).toContain("Reply to change the preview…");
    expect(await version()).toBe(1);
  });

  it("6d → 6e: Apply runs it as one change set; the reply lists each part and the panel reads version 2", async () => {
    const page = await b.go(host(), "/a/contracts/customize");
    const plan = page.html.match(/customize\/apply\?plan=([0-9a-f-]{36})/)![1]!;
    const applied = await b.go(host(), `/a/contracts/customize/apply?plan=${plan}`, {});
    expect(applied.status).toBe(303);
    expect(await version()).toBe(2);
    const after = await b.go(host(), "/a/contracts/customize");
    expect(after.html).toContain("Done. Customer contracts is at version 2.");
    expect(after.html).toContain("Nothing changes for anyone until every part is done.");
    expect(after.html).toContain("Applied: Legal check step.");
    expect(after.html).toMatch(/Version 2 · /);
    expect(after.html).not.toContain("customize/apply?plan=");
    const again = await b.go(host(), `/a/contracts/customize/apply?plan=${plan}`, {});
    expect(again.status).not.toBe(303);
    expect(await version()).toBe(2);
  });
});
