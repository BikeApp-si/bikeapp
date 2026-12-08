import { asApp } from "../../../test/app-role.ts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { contractsFile } from "../../../test/fixtures.ts";
import { createApp } from "../../app.tsx";
import { freshCompany, resetAuth } from "../../auth/test-helpers.ts";
import { connect } from "../../db.ts";
import { installApp } from "../../kernel/company.ts";
import { write } from "../../kernel/write.ts";
import { schemaFor } from "../../tables/apply.ts";
import { Browser, hostOf, ROOT } from "../test-browser.ts";

// Home and Chats through the service (F9): everyone writes to Bike from Home, each chat is its author's alone.
const sql = connect(process.env.FREEWHEEL_TEST_DATABASE_URL!);
afterAll(() => sql.end());
const app = createApp({ ...asApp(sql), rootHost: ROOT });
let address = "";

beforeAll(async () => {
  await resetAuth(sql, "thome");
  const co = await freshCompany(sql, "thome", "wade@fernwood.dev");
  address = co.address;
  await sql.unsafe(`insert into "${schemaFor(address)}".people (id, name, email) values (gen_random_uuid(), 'Maya Chen', 'maya@fernwood.dev')`);
  await installApp(sql, address, { key: "contracts", id: "contracts", file: contractsFile([co.personId]) });
});

describe("Home and Chats", () => {
  it("gives an admin the message box, Do it yourself with the forms they may fill, and their recent chats", async () => {
    const b = new Browser(app, "10.40.0.1");
    await b.signIn(address, "wade@fernwood.dev");
    const home = await b.go(hostOf(address), "/home");
    expect(home.html).toContain('aria-label="Message to Bike"');
    expect(home.html).toContain("Do it yourself");
    // As Bike 1: a sheet is a form here only when it names its add action; an admin also gets Add a person.
    expect(home.html).not.toContain('href="/a/contracts?sheet=contracts&amp;new=1"');
    expect(home.html).toContain('href="/people?new=1"');
    expect(home.html).not.toContain("Recent chats");

    const sent = await b.go(hostOf(address), "/home/chat", { text: "Move Northwind to Signed" }, { origin: `http://${hostOf(address)}` });
    expect(sent.status).toBe(303);
    const chat = await b.go(hostOf(address), sent.location!);
    expect(chat.html).toContain("Move Northwind to Signed");
    const id = new URL(sent.location!, "http://x").searchParams.get("chat")!;
    await b.go(hostOf(address), "/home/chat", { chat: id, text: "and Acme too" }, { origin: `http://${hostOf(address)}` });
    expect((await b.go(hostOf(address), `/home?chat=${id}`)).html).toContain("and Acme too");

    const again = await b.go(hostOf(address), "/home");
    expect(again.html).toContain("Recent chats");
    expect(again.html).toContain("Move Northwind to Signed");
    const list = await b.go(hostOf(address), "/chats");
    expect(list.html).toContain("Your 1 conversation with Bike. Only you see them.");
    // F16: an admin's chat is one Bike answers (a plan, until Create), no longer a task chat.
    expect(list.html).toContain("Plan");
    const found = await b.part(address, "/chats/search?q=acm");
    expect(found.html).toContain("<b");
    expect((await b.part(address, "/chats/search?q=payroll")).html).not.toContain("Move Northwind");
  });

  it("gives an employee the same chat, and never another person's chats", async () => {
    const wade = new Browser(app, "10.40.0.2");
    await wade.signIn(address, "wade@fernwood.dev");
    const theirs = (await wade.go(hostOf(address), "/home/chat", { text: "Private question" }, { origin: `http://${hostOf(address)}` })).location!;
    const b = new Browser(app, "10.40.0.3");
    await b.signIn(address, "maya@fernwood.dev");
    const home = await b.go(hostOf(address), "/home");
    expect(home.html).toContain("Good ");
    expect(home.html).toContain('aria-label="Message to Bike"');
    expect(home.html).not.toContain("Do it yourself");
    expect(home.html).toContain('href="/chats"');
    expect((await b.go(hostOf(address), theirs)).status).toBe(404);
    expect((await b.go(hostOf(address), "/chats")).html).not.toContain("Private question");
    const forged = await b.go(hostOf(address), "/home/chat", { chat: new URL(theirs, "http://x").searchParams.get("chat")!, text: "hi" }, { origin: `http://${hostOf(address)}` });
    expect(forged.status).toBe(404);
  });

  it("⌘K lists only what the person may open: rows by a few letters, apps, the forms they may fill, and pages", async () => {
    const wade = new Browser(app, "10.40.0.4");
    await wade.signIn(address, "wade@fernwood.dev");
    const [ada] = await sql.unsafe<{ id: string }[]>(`select id from "${schemaFor(address)}".people where email = 'wade@fernwood.dev'`);
    await write(sql, { company: address, person: ada!.id, way: "screen", today: "2026-12-07" }, [{ kind: "add", app: "contracts", sheet: "contracts", values: { customer: "Northwind", value: 100 } }]);
    const all = await wade.part(address, "/commands?q=");
    for (const t of ["Customer contracts", "New row", "Home", "Chats"]) expect(all.html).toContain(t);
    const found = await wade.part(address, "/commands?q=north");
    expect(found.html).toContain("Rows");
    expect(found.html).toContain("Northwind");
    expect(found.html).not.toContain("New row");
    const maya = new Browser(app, "10.40.0.5");
    await maya.signIn(address, "maya@fernwood.dev");
    const hers = await maya.part(address, "/commands?q=");
    expect(hers.html).not.toContain("Customer contracts");
    expect((await maya.part(address, "/commands?q=north")).html).toContain("Nothing found.");
  });
});
