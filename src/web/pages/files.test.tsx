import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { CapabilityFile } from "../../appfile/file.ts";
import { createApp } from "../../app.tsx";
import { freshCompany, resetAuth } from "../../auth/test-helpers.ts";
import { connect } from "../../db.ts";
import { installApp } from "../../kernel/company.ts";
import { write } from "../../kernel/write.ts";
import { schemaFor } from "../../tables/apply.ts";
import { Browser, hostOf, ROOT } from "../test-browser.ts";

// A row's file question through the service (Bike 1's field-input FileInput, the files route and data.spec's "Replace
// on 7b uploads to storage and the file opens"): a file chosen in the record is kept and put in the row; it opens for
// whoever can see the row and for no one else; Remove empties it; a form's upload comes back as its value.
const sql = connect(process.env.FREEWHEEL_TEST_DATABASE_URL!);
afterAll(() => sql.end());
const app = createApp({ sql, rootHost: ROOT });
const RITA = "00000000-0000-4000-8000-0000000000f2";
const MAYA = "00000000-0000-4000-8000-0000000000f3";
let address = "";
let kova = "";
let wade: Browser;
let rita: Browser;
let maya: Browser;

function contracts(manager: string): CapabilityFile {
  return {
    name: "Contracts",
    icon: "file-pen-line",
    sheets: [
      {
        id: "contracts",
        name: "Contracts",
        kind: "list",
        titleColumn: "customer",
        columns: [
          { id: "customer", name: "Customer", type: "text", required: true },
          { id: "owner", name: "Owner", type: "person" },
          { id: "signed", name: "Signed contract", type: "file" },
        ],
      },
    ],
    roles: [
      { id: "managers", name: "Managers", members: { kind: "people", people: [manager] }, can: ["see", "add", "edit"], scope: "all" },
      { id: "owners", name: "Owners", members: { kind: "column", sheet: "contracts", column: "owner" }, can: ["see"], scope: "own", scopeColumns: { contracts: { column: "owner" } } },
    ],
    rules: [],
    later: [],
  };
}

const pdf = (name: string, text = "%PDF-1.7 signed") => {
  const f = new FormData();
  f.set("file", new File([text], name, { type: "application/pdf" }));
  return f;
};
// A file is kept as JSON text (setup.ts): its id, quoted.
const signed = async () => {
  const v = (await sql.unsafe(`select signed #>> '{}' as v from "${schemaFor(address)}".contracts__contracts where __id = $1`, [kova]))[0]!.v as string | null;
  return v ? (JSON.parse(v) as string) : null;
};
const fileAction = (extra = "") => `/a/contracts/file?sheet=contracts&row=${kova}&col=signed${extra}`;

beforeAll(async () => {
  await resetAuth(sql, "tfil");
  const co = await freshCompany(sql, "tfil", "wade@fernwood.dev");
  address = co.address;
  await sql.unsafe(`insert into "${schemaFor(address)}".people (id, name, email) values ($1, 'Rita Gomez', 'rita@fernwood.dev'), ($2, 'Maya Chen', 'maya@fernwood.dev')`, [RITA, MAYA]);
  await installApp(sql, address, { key: "contracts", id: "contracts", file: contracts(co.personId) });
  kova = (await write(sql, { company: address, person: co.personId, way: "screen", today: "2026-12-07" }, [{ kind: "add", app: "contracts", sheet: "contracts", values: { customer: "Kova", owner: RITA } }])).rows[0]!;
  wade = new Browser(app, "10.60.0.1");
  rita = new Browser(app, "10.60.0.2");
  maya = new Browser(app, "10.60.0.3");
  await wade.signIn(address, "wade@fernwood.dev");
  await rita.signIn(address, "rita@fernwood.dev");
  await maya.signIn(address, "maya@fernwood.dev");
});

describe("a file question in the record", () => {
  it("offers Choose a file to someone who may change the row, and nothing to someone who may only see it", async () => {
    expect((await wade.part(address, `/a/contracts/row?sheet=contracts&row=${kova}`)).html).toContain("Choose a file");
    expect((await rita.part(address, `/a/contracts/row?sheet=contracts&row=${kova}`)).html).not.toContain("Choose a file");
  });

  it("keeps the chosen file, puts it in the row with an Undo, and opens it for whoever can see the row", async () => {
    const p = await wade.part(address, fileAction(), pdf("Kova-MSA-2026.pdf"));
    expect(p.html).toContain("Kova-MSA-2026.pdf");
    expect(p.html).toContain("Changed Signed contract on Kova");
    expect(p.html).toContain("Replace");
    const id = (await signed())!;
    expect(p.html).toContain(`/files/${id}`);
    const opened = await rita.go(hostOf(address), `/files/${id}`);
    expect(opened.status).toBe(200);
    expect(opened.res.headers.get("content-type")).toBe("application/pdf");
    expect(opened.res.headers.get("content-disposition")).toBe("inline; filename*=UTF-8''Kova-MSA-2026.pdf");
    expect(opened.html).toBe("%PDF-1.7 signed");
    const refused = await maya.go(hostOf(address), `/files/${id}`);
    expect(refused.status).toBe(404);
    expect(refused.html).toBe("That file doesn't exist, or you can't see it.");
  });

  it("refuses a file that isn't what its name says, and the row keeps its file", async () => {
    const before = await signed();
    const p = await wade.part(address, fileAction(), pdf("invoice.pdf", "MZ this is a program"));
    expect(p.html).toContain("That file isn&#39;t the kind its name says.");
    expect(await signed()).toBe(before);
  });

  it("removes the file with Remove", async () => {
    const p = await wade.part(address, fileAction("&remove=1"), {});
    expect(p.html).toContain("Changed Signed contract on Kova");
    expect(await signed()).toBeNull();
  });
});

describe("a file question in a form", () => {
  it("answers the upload with the question's value, written when the form is saved", async () => {
    const f = await wade.part(address, "/a/contracts/upload?sheet=contracts&col=signed", pdf("Renewal.pdf"));
    const id = /name="v\.signed" value="([0-9a-f-]{36})"/.exec(f.html)?.[1];
    expect(id).toBeTruthy();
    expect(f.html).toContain("Renewal.pdf");
    await wade.part(address, `/a/contracts/save?sheet=contracts&row=${kova}`, { "v.customer": "Kova", [`v.signed`]: id! });
    expect(await signed()).toBe(id);
    const edit = await wade.part(address, `/a/contracts/row?sheet=contracts&row=${kova}&edit=1`);
    expect(edit.html).toContain("Renewal.pdf");
  });
});
