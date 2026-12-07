import { asApp } from "../../../test/app-role.ts";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { contractsFile } from "../../../test/fixtures.ts";
import { createApp } from "../../app.tsx";
import { freshCompany, resetAuth } from "../../auth/test-helpers.ts";
import { connect } from "../../db.ts";
import { installApp } from "../../kernel/company.ts";
import { replyAddress, type Reader } from "../../kernel/replies.ts";
import { write } from "../../kernel/write.ts";
import { schemaFor } from "../../tables/apply.ts";
import { Browser, ROOT } from "../test-browser.ts";

// Email through the service (F13): the logo by address for emails, Postmark posting a reply to the inbound address
// (its secret checked), and the Undo page an answer links to: a link only shows the change; the button undoes it.
const sql = connect(process.env.FREEWHEEL_TEST_DATABASE_URL!);
afterAll(() => sql.end());

let address = "";
let wade = "";
let row = "";
const KRISHNA = "00000000-0000-4000-8000-0000000000f2";
const host = () => `${address}.${ROOT}`;
const reader: Reader = async () => ({ changes: [{ kind: "change", app: "contracts", sheet: "contracts", row, values: { customer: "Northwind Ltd" } }], skipped: [] });
const app = createApp({ ...asApp(sql), rootHost: ROOT, reader });
let b: Browser;
let k: Browser;

beforeAll(async () => {
  vi.stubEnv("REPLY_SIGNING_KEY", "page-test-key");
  vi.stubEnv("POSTMARK_INBOUND_SECRET", "inbound-secret");
  vi.spyOn(console, "error").mockImplementation(() => {});
  await resetAuth(sql, "temail");
  const co = await freshCompany(sql, "temail", "wade@fernwood.dev");
  address = co.address;
  wade = co.personId;
  await sql.unsafe(`insert into "${schemaFor(address)}".people (id, name, email, manager) values ($1, 'Krishna', 'krishna@fernwood.dev', $2)`, [KRISHNA, wade]);
  await installApp(sql, address, { key: "contracts", id: "contracts", file: contractsFile([wade]) }, wade);
  row = (await write(sql, { company: address, person: wade, way: "screen", today: "2026-12-07" }, [{ kind: "add", app: "contracts", sheet: "contracts", values: { customer: "Northwind", value: 3_840_000, owner: KRISHNA } }])).rows[0]!;
  b = new Browser(app, "10.34.0.1");
  await b.signIn(address, "wade@fernwood.dev");
  k = new Browser(app, "10.34.0.2");
  await k.signIn(address, "krishna@fernwood.dev");
});
afterAll(() => vi.unstubAllEnvs());

const post = (body: unknown, secret = "inbound-secret") =>
  app.request("/email/inbound", {
    method: "POST",
    headers: { host: ROOT, "content-type": "application/json", authorization: `Basic ${Buffer.from(`postmark:${secret}`).toString("base64")}` },
    body: JSON.stringify(body),
  });

describe("email through the service", () => {
  it("serves Bike's mark and the company's logo to emails, signed in or not", async () => {
    const mark = await new Browser(app).go(ROOT, "/email-logo.png");
    expect(mark.status).toBe(200);
    expect(mark.res.headers.get("content-type")).toBe("image/png");
    expect((await new Browser(app).go(host(), "/logo.png")).status).toBe(200);
  });

  it("takes a reply Postmark posts, with its secret, and answers it with an Undo that only the button uses", async () => {
    const [o] = await sql.unsafe<{ seq: string }[]>(`insert into "${schemaFor(address)}".outbox (person, kind, payload, sent_at) values ($1, 'morning', '{}', now()) returning seq::text`, [wade]);
    const inbound = {
      From: "wade@fernwood.dev",
      FromFull: { Email: "wade@fernwood.dev" },
      ToFull: [{ Email: replyAddress(address, o!.seq) }],
      Subject: "Re: 1 thing waits on you",
      MessageID: "pm-1",
      Headers: [{ Name: "Message-ID", Value: "<r1@fernwood.dev>" }, { Name: "Received-SPF", Value: "Pass" }],
      TextBody: "Call it Northwind Ltd.\n\nOn Mon, Bike wrote:\n> quoted",
      StrippedTextReply: "Call it Northwind Ltd.",
      Attachments: [],
    };
    expect((await post(inbound, "wrong")).status).toBe(401);
    const res = await post(inbound);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ taken: true });
    const [answer] = await sql.unsafe(`select payload from "${schemaFor(address)}".outbox where kind = 'reply'`);
    const set = answer!.payload.done[0].changeSet as string;
    expect(answer!.payload.done[0].text).toBe("Changed Customer on Northwind Ltd in Customer contracts");

    const page = await b.go(host(), `/undo?set=${set}`);
    expect(page.html).toContain("Undo this change you made by email?");
    expect(page.html).toContain("Changed Northwind Ltd in Customer contracts");
    expect((await k.go(host(), `/undo?set=${set}`)).html).toContain("yours to undo, or it");
    const done = await b.go(host(), `/undo?set=${set}`, {}, { origin: `http://${host()}` });
    expect(done.location).toBe(`/undo?set=${set}&done=1`);
    expect((await b.go(host(), done.location!)).html).toContain("Undone.");
    const again = await b.go(host(), `/undo?set=${set}`, {}, { origin: `http://${host()}` });
    expect(decodeURIComponent(again.location!)).toContain("already been undone");
  });

  it("isn't there without the inbound secret set", async () => {
    vi.stubEnv("POSTMARK_INBOUND_SECRET", "");
    expect((await post({})).status).toBe(404);
    vi.stubEnv("POSTMARK_INBOUND_SECRET", "inbound-secret");
  });
});
