import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { contractsFile } from "../../../test/fixtures.ts";
import { createApp } from "../../app.tsx";
import { freshCompany, resetAuth } from "../../auth/test-helpers.ts";
import { connect } from "../../db.ts";
import { installApp } from "../../kernel/company.ts";
import { schemaFor } from "../../tables/apply.ts";
import { Browser, hostOf, ROOT } from "../test-browser.ts";

// Email in on screen (plan §9m): the app's ⋯ menu shows its address and turns it on (admins only); an email from a
// person of the company to it, posted as Postmark posts it, waits in their Inbox under "By email"; its page is a form
// to check, and Add saves it by email. With no AI here, the row comes with the subject as its title.
const sql = connect(process.env.FREEWHEEL_TEST_DATABASE_URL!);
const app = createApp({ sql, rootHost: ROOT });
const RITA = "00000000-0000-4000-8000-0000000000f2";
const SECRET = "test-inbound-secret";
let address = "";
let wade: Browser;
let rita: Browser;
let inAddress = "";

const inbound = (body: Record<string, unknown>) =>
  app.request("/email/inbound", {
    method: "POST",
    headers: { host: ROOT, "content-type": "application/json", authorization: `Basic ${Buffer.from(`postmark:${SECRET}`).toString("base64")}` },
    body: JSON.stringify(body),
  });
const postmark = (from: string, subject: string, text: string) => ({
  FromFull: { Email: from },
  ToFull: [{ Email: inAddress }],
  OriginalRecipient: inAddress,
  Subject: subject,
  TextBody: text,
  Headers: [{ Name: "Received-SPF", Value: "Pass (sender SPF authorized)" }, { Name: "Message-ID", Value: `<${subject.replace(/\W/g, "")}@mail.example>` }],
  Attachments: [],
});

beforeAll(async () => {
  vi.stubEnv("POSTMARK_INBOUND_SECRET", SECRET);
  vi.stubEnv("REPLY_DOMAIN", "reply.bikeapp.si");
  await resetAuth(sql, "tinei");
  const co = await freshCompany(sql, "tinei", "wade@fernwood.dev");
  address = co.address;
  await sql.unsafe(`insert into "${schemaFor(address)}".people (id, name, email) values ($1, 'Rita Gomez', 'rita@fernwood.dev')`, [RITA]);
  await installApp(sql, address, { key: "contracts", id: "contracts", file: contractsFile([co.personId]) });
  wade = new Browser(app, "10.72.0.1");
  rita = new Browser(app, "10.72.0.2");
  await wade.signIn(address, "wade@fernwood.dev");
  await rita.signIn(address, "rita@fernwood.dev");
});
afterAll(async () => {
  vi.unstubAllEnvs();
  await sql.end();
});

describe("an app's address in its ⋯ menu", () => {
  it("is offered to admins, off until turned on, then shown to copy", async () => {
    expect((await wade.go(hostOf(address), "/a/contracts")).html).toContain("Email in");
    const off = await wade.part(address, "/a/contracts/email-in/ask", {});
    expect(off.html).toContain("Email in is off.");
    expect(off.html).toContain("Turn on");
    const on = await wade.part(address, "/a/contracts/email-in?on=1", {});
    inAddress = on.html.match(/value="([a-z0-9-]+\.in\.[a-z2-7]{24}@reply\.bikeapp\.si)"/)![1]!;
    expect(on.html).toContain("Turn off");
    expect((await rita.part(address, "/a/contracts/email-in/ask", {})).html).toContain("Only admins can turn email in on or off.");
    expect((await rita.part(address, "/a/contracts/email-in?on=0", {})).html).toContain("Only admins can turn email in on or off.");
  });
});

describe("an emailed row in the Inbox", () => {
  it("waits on its sender under By email, opens as a form to check, and is added by email", async () => {
    expect(await (await inbound(postmark("wade@fernwood.dev", "Fwd: Northwind renewal", "Signed, see you in January."))).json()).toEqual({ taken: true });
    const inbox = await wade.go(hostOf(address), "/inbox");
    expect(inbox.html).toContain('aria-label="By email"');
    expect(inbox.html).toContain("Fwd: Northwind renewal");
    expect((await rita.go(hostOf(address), "/inbox")).html).not.toContain("By email");
    const id = inbox.html.match(/\/inbox\/email\/([0-9a-f-]{36})/)![1]!;
    const page = await wade.go(hostOf(address), `/inbox/email/${id}`);
    for (const t of ["Bike couldn&#39;t read this email, so only its files are filled in.", 'value="Northwind renewal"', "Add row", "Decline"]) expect(page.html).toContain(t);
    expect((await rita.go(hostOf(address), `/inbox/email/${id}`)).html).toContain("That isn&#39;t waiting on you.");
    // A required field left empty is said, and nothing is written.
    expect((await wade.part(address, `/inbox/email/${id}/add`, { "v.customer": "Northwind", "v.value": "" })).html).toMatch(/Value a year/);
    const added = await wade.part(address, `/inbox/email/${id}/add`, { "v.customer": "Northwind", "v.value": "41,000" });
    expect(added.res.headers.get("HX-Redirect")).toMatch(/^\/a\/contracts\?sheet=contracts&row=[0-9a-f-]{36}$/);
    const [row] = await sql.unsafe(`select customer, value::int as value from "${schemaFor(address)}".contracts__contracts`);
    expect(row).toEqual({ customer: "Northwind", value: 4_100_000 });
    const [set] = await sql.unsafe(`select way from "${schemaFor(address)}".change_sets order by seq desc limit 1`);
    expect(set).toEqual({ way: "email" });
    expect((await wade.go(hostOf(address), "/inbox")).html).not.toContain("By email");
  });

  it("is dropped on Decline", async () => {
    await inbound(postmark("wade@fernwood.dev", "Fwd: Acme quote", "Quote attached."));
    const id = (await wade.go(hostOf(address), "/inbox")).html.match(/\/inbox\/email\/([0-9a-f-]{36})/)![1]!;
    expect((await wade.part(address, `/inbox/email/${id}/decline`, {})).res.headers.get("HX-Redirect")).toBe("/inbox");
    expect((await wade.go(hostOf(address), "/inbox")).html).not.toContain("By email");
  });

  it("from a stranger is left unread", async () => {
    expect(await (await inbound(postmark("mallory@evil.example", "Fwd: Invoice", "Pay now."))).json()).toEqual({ taken: false });
  });
});
