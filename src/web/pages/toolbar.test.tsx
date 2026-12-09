import { asApp } from "../../../test/app-role.ts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { contractsFile } from "../../../test/fixtures.ts";
import { createApp } from "../../app.tsx";
import { freshCompany, resetAuth } from "../../auth/test-helpers.ts";
import { connect } from "../../db.ts";
import { installApp } from "../../kernel/company.ts";
import { write } from "../../kernel/write.ts";
import { schemaFor } from "../../tables/apply.ts";
import { Browser, ROOT } from "../test-browser.ts";

// The Data tab's toolbar (F10): filters and their chips, grouping with subtotals, the board, columns kept per person,
// saved views, and changes to picked rows. Each request is the one the page sends.
const sql = connect(process.env.FREEWHEEL_TEST_DATABASE_URL!);
afterAll(() => sql.end());
const app = createApp({ ...asApp(sql), rootHost: ROOT });

let address = "";
let wade = "";
const KRISHNA = "00000000-0000-4000-8000-0000000000b2";
const ids: Record<string, string> = {};

beforeAll(async () => {
  await resetAuth(sql, "ttool");
  const co = await freshCompany(sql, "ttool", "wade@fernwood.dev");
  address = co.address;
  wade = co.personId;
  await sql.unsafe(`insert into "${schemaFor(address)}".people (id, name, email) values ($1, 'Krishna', 'krishna@fernwood.dev')`, [KRISHNA]);
  await installApp(sql, address, { key: "contracts", id: "contracts", file: contractsFile([wade]) });
  const ctx = { company: address, person: wade, way: "screen" as const, today: "2026-12-07" };
  for (const [customer, value, start, owner] of [["Northwind", 3_840_000, "2026-01-15", KRISHNA], ["Acme Health", 2_880_000, "2026-03-02", wade], ["Pinecone Labs", 1_920_000, "2026-01-20", KRISHNA], ["Orbit Health", 1_440_000, "2026-03-09", wade]] as const) {
    const w = await write(sql, ctx, [{ kind: "add", app: "contracts", sheet: "contracts", values: { customer, value, start, owner } }]);
    ids[customer] = w.rows[0]!;
  }
});

const status = async (customer: string) => {
  const [r] = await sql.unsafe(`select status, owner from "${schemaFor(address)}".contracts__contracts where customer = $1`, [customer]);
  return r!;
};
let wadeB: Browser | null = null;
const asWade = async () => {
  if (!wadeB) {
    wadeB = new Browser(app, "10.31.0.1");
    await wadeB.signIn(address, "wade@fernwood.dev");
  }
  return wadeB;
};
const page = async (b: Browser, path: string) => b.go(`${address}.${ROOT}`, path);
const head = (html: string) => html.slice(html.indexOf("<thead>"), html.indexOf("</thead>"));
const picked = (...names: string[]) => new URLSearchParams(names.map((n) => ["row", ids[n]!]));

describe("the toolbar", () => {
  it("filters by a person, by words and by a range, each as a chip that takes it off", async () => {
    const b = await asWade();
    const sent = await page(b, `/a/contracts?sheet=contracts&add.in.owner=${KRISHNA}`);
    expect(sent.status).toBe(303);
    const at = new URL(sent.location!, "http://x");
    expect(JSON.parse(at.searchParams.get("f")!)).toEqual([{ column: "owner", op: "in", values: [KRISHNA] }]);
    const shown = await page(b, sent.location!);
    expect(shown.html).toContain("Owner: Krishna");
    expect(shown.html).toContain("Northwind");
    expect(shown.html).not.toContain("Acme Health");
    expect(shown.html).toContain("· showing 2");
    expect(shown.html).toContain('aria-label="Remove Owner: Krishna"');

    const words = await page(b, `/a/contracts?sheet=contracts&add.has.customer=health`);
    const health = await page(b, words.location!);
    expect(health.html).toContain("Customer contains health");
    expect(health.html).toContain("· showing 2");
    expect(health.html).not.toContain("Northwind");

    const range = await page(b, `/a/contracts?sheet=contracts&add.from.value=20%2C000`);
    const big = await page(b, range.location!);
    expect(big.html).toContain("Value a year from $20,000");
    expect(big.html).toContain("Northwind");
    expect(big.html).toContain("Acme Health");
    expect(big.html).not.toContain("Pinecone Labs");
  });

  it("groups rows by a person or a month, each with its count and sum", async () => {
    const b = await asWade();
    const byOwner = await b.part(address, "/a/contracts/table?sheet=contracts&group=owner");
    expect(byOwner.html).toContain(`data-group="${KRISHNA}"`);
    expect(byOwner.html).toContain("Sum $57,600");
    expect(byOwner.html).toContain("Sum $43,200");
    expect(byOwner.html).toContain("Sum $100,800");
    const byMonth = await b.part(address, "/a/contracts/table?sheet=contracts&group=start&by=month");
    const months = [...byMonth.html.matchAll(/data-group="([^"]+)"/g)].map((m) => m[1]);
    expect(months).toEqual(["2026-01", "2026-03"]);
    expect(byMonth.html).toContain("Jan 2026");
  });

  it("shows the sheet as a board; a card dragged to an allowed step moves, a refused one stays with the reason", async () => {
    const b = await asWade();
    const board = await b.part(address, "/a/contracts/table?sheet=contracts&layout=board");
    expect(board.html).toContain('data-lane="draft"');
    expect(board.html).toContain(`data-card="${ids.Northwind}"`);
    expect(board.html).toContain('data-board="/a/contracts/move?sheet=contracts&amp;layout=board"');
    const moved = await b.part(address, `/a/contracts/move?sheet=contracts&layout=board&row=${ids["Pinecone Labs"]}&step=signed`, {});
    expect(moved.html).toContain("Moved Pinecone Labs to Signed");
    expect(moved.html).toContain("data-board");
    expect((await status("Pinecone Labs")).status).toBe("signed");
    const refused = await b.part(address, `/a/contracts/move?sheet=contracts&layout=board&row=${ids["Orbit Health"]}&step=renewed`, {});
    expect(refused.html).not.toContain("Moved Orbit Health");
    expect(refused.html).toContain("data-board");
    expect((await status("Orbit Health")).status).toBe("draft");
  });

  it("keeps the columns a person chose to see", async () => {
    const b = await asWade();
    const shown = ["value", "start", "renews", "owner", "days_left", "status"];
    const saved = await b.part(address, "/a/contracts/columns?sheet=contracts", new URLSearchParams(shown.map((s) => ["show", s])));
    // Saved at once from the open menu: the table is told to redraw.
    expect(saved.status).toBe(204);
    expect(saved.res.headers.get("hx-trigger")).toBe("bike:table");
    expect(head((await page(b, "/a/contracts")).html)).not.toContain("Notice");
    await b.part(address, "/a/contracts/columns?sheet=contracts", new URLSearchParams([...shown, "notice"].map((s) => ["show", s])));
    expect(head((await page(b, "/a/contracts")).html)).toContain("Notice");
  });

  it("saves a view; an admin may share it, an owner keeps theirs to themselves", async () => {
    const b = await asWade();
    const f = JSON.stringify([{ column: "owner", op: "in", values: [KRISHNA] }]);
    const saved = await b.part(address, "/a/contracts/views", { sheet: "contracts", f, group: "status", name: "Krishna's contracts", shared: "1" });
    const to = saved.res.headers.get("hx-redirect")!;
    expect(to).toMatch(/view=/);
    const opened = await page(b, to);
    expect(opened.html).toContain("Krishna&#39;s contracts");
    expect(opened.html).toContain("Owner: Krishna");
    expect(opened.html).toContain('data-group="draft"');
    expect(opened.html).not.toContain("Acme Health");

    const k = new Browser(app, "10.31.0.2");
    await k.signIn(address, "krishna@fernwood.dev");
    expect((await page(k, "/a/contracts")).html).toContain("Krishna&#39;s contracts");
    const refused = await k.part(address, "/a/contracts/views", { sheet: "contracts", name: "Mine", shared: "1" });
    expect(refused.status).toBe(400);
    expect(refused.html).toBe("Only an admin of this app can share a view.");
    expect((await k.part(address, "/a/contracts/views", { sheet: "contracts", name: "Mine" })).res.headers.get("hx-redirect")).toMatch(/view=/);
    expect((await page(b, "/a/contracts")).html).not.toContain(">Mine<");
  });

  it("moves picked rows to a step they can all take, and changes their owner, each as one change", async () => {
    const b = await asWade();
    const moves = await b.part(address, "/a/contracts/bulk/moves?sheet=contracts", picked("Northwind", "Acme Health"));
    expect(moves.html).toContain("step=signed");
    expect(moves.html).not.toContain("step=renewed");
    const moved = await b.part(address, "/a/contracts/bulk?sheet=contracts&step=signed", picked("Northwind", "Acme Health"));
    expect(moved.html).toContain("Moved 2 rows to Signed");
    expect((await status("Northwind")).status).toBe("signed");
    expect((await status("Acme Health")).status).toBe("signed");
    const set = moved.html.match(/set=([0-9a-f-]{36})/)![1]!;
    const [n] = await sql.unsafe(`select count(*)::int as n from "${schemaFor(address)}".changes where change_set = $1`, [set]);
    expect(n!.n).toBe(2);

    const owner = await b.part(address, `/a/contracts/bulk?sheet=contracts&col=owner&value=${wade}`, picked("Northwind", "Pinecone Labs"));
    expect(owner.html).toContain("Changed Owner on 2 rows");
    expect((await status("Pinecone Labs")).owner).toBe(wade);
    await b.part(address, `/a/contracts/undo?sheet=contracts&set=${owner.html.match(/set=([0-9a-f-]{36})/)![1]}`, {});
    expect((await status("Pinecone Labs")).owner).toBe(KRISHNA);
  });
});
