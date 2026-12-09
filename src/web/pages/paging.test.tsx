import { asApp } from "../../../test/app-role.ts";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { contractsFile } from "../../../test/fixtures.ts";
import { createApp } from "../../app.tsx";
import { freshCompany, resetAuth } from "../../auth/test-helpers.ts";
import { connect } from "../../db.ts";
import { installApp } from "../../kernel/company.ts";
import { EXACT } from "../../kernel/counts.ts";
import { write } from "../../kernel/write.ts";
import { schemaFor } from "../../tables/apply.ts";
import { Browser, ROOT } from "../test-browser.ts";
import { countWords } from "./app.tsx";

// The Data tab a page at a time (G4): 100 rows, then the next 100 as the last scrolls into view; a group's heading
// once and its subtotal after its last row, across pages; a board's columns 25 cards at a time; counts about past
// the limit; a change to a row far down the table.
const sql = connect(process.env.FREEWHEEL_TEST_DATABASE_URL!);
afterAll(() => sql.end());
const app = createApp({ ...asApp(sql), rootHost: ROOT });
const KRISHNA = "00000000-0000-4000-8000-0000000000c2";
const upTo = EXACT.upTo;
afterEach(() => {
  EXACT.upTo = upTo;
});

let address = "";
let b: Browser;
const ids: string[] = [];
const rowsIn = (html: string) => [...html.matchAll(/<tr[^>]* data-row="([^"]+)"/g)].map((m) => m[1]!);
const moreOf = (html: string) => html.match(/hx-get="([^"]*\/rows\?[^"]*)"/)?.[1]?.replace(/&amp;/g, "&") ?? null;

beforeAll(async () => {
  await resetAuth(sql, "tpage");
  const co = await freshCompany(sql, "tpage", "wade@fernwood.dev");
  address = co.address;
  await sql.unsafe(`insert into "${schemaFor(address)}".people (id, name, email) values ($1, 'Krishna', 'krishna@fernwood.dev')`, [KRISHNA]);
  await installApp(sql, address, { key: "contracts", id: "contracts", file: contractsFile([co.personId]) });
  const ctx = { company: address, person: co.personId, way: "screen" as const, today: "2026-12-07" };
  const ops = Array.from({ length: 230 }, (_, i) => ({ kind: "add" as const, app: "contracts", sheet: "contracts", values: { customer: `Customer ${String(i).padStart(3, "0")}`, value: 100_000 + i, owner: i < 120 ? co.personId : KRISHNA } }));
  ids.push(...(await write(sql, ctx, ops)).rows);
  await sql.unsafe(`analyze "${schemaFor(address)}".contracts__contracts`);
  b = new Browser(app, "10.32.0.1");
  await b.signIn(address, "wade@fernwood.dev");
});

describe("a table a page at a time", () => {
  it("draws 100 rows, then each next page as it scrolls, to the end", async () => {
    const first = await b.part(address, "/a/contracts/table?sheet=contracts");
    expect(rowsIn(first.html)).toEqual(ids.slice(0, 100));
    expect(first.html).toContain("Count 230");
    expect(first.html).toContain('hx-trigger="intersect once"');
    const second = await b.part(address, moreOf(first.html)!);
    expect(rowsIn(second.html)).toEqual(ids.slice(100, 200));
    const third = await b.part(address, moreOf(second.html)!);
    expect(rowsIn(third.html)).toEqual(ids.slice(200));
    expect(moreOf(third.html)).toBeNull();
  });

  it("draws again as many rows as were loaded, and changes a row far down the table", async () => {
    expect(rowsIn((await b.part(address, "/a/contracts/table?sheet=contracts&upto=230")).html)).toHaveLength(230);
    const far = ids[180]!;
    const editor = await b.part(address, `/a/contracts/cell?sheet=contracts&row=${far}&col=notice`);
    expect(editor.status).toBe(200);
    const saved = await b.part(address, `/a/contracts/cell?sheet=contracts&row=${far}&col=notice`, { "v.notice": "45" });
    expect(saved.html).toContain("Changed Notice on Customer 180");
    const [r] = await sql.unsafe(`select notice from "${schemaFor(address)}".contracts__contracts where __id = $1`, [far]);
    expect(r!.notice).toBe(45);
  });

  it("puts a group's heading once and its subtotal after its last row, across pages", async () => {
    const first = await b.part(address, "/a/contracts/table?sheet=contracts&group=owner");
    const second = await b.part(address, moreOf(first.html)!);
    const third = await b.part(address, moreOf(second.html)!);
    const html = first.html + second.html + third.html;
    expect(rowsIn(html)).toHaveLength(230);
    expect(html.match(new RegExp(`data-group="${KRISHNA}"`, "g"))).toHaveLength(1);
    expect(html.match(/Count 110\b/g)).toHaveLength(1);
    expect(html.match(/Count 120\b/g)).toHaveLength(1);
    // Krishna's 110 rows add up to their values, in SQL.
    const sum = Array.from({ length: 110 }, (_, i) => 100_000 + 120 + i).reduce((a, x) => a + x, 0);
    expect(html).toContain(`Sum $${(sum / 100).toLocaleString("en-US", { minimumFractionDigits: 2 })}`);
  });

  it("shows a board's columns 25 cards at a time, with each column's count", async () => {
    const board = await b.part(address, "/a/contracts/table?sheet=contracts&layout=board");
    expect(board.html.match(/data-card=/g)).toHaveLength(25);
    const more = board.html.match(/hx-get="([^"]*\/lane\?[^"]*)"/)?.[1]?.replace(/&amp;/g, "&");
    expect(more).toContain("lane=draft");
    const next = await b.part(address, more!);
    expect(next.html.match(/data-card=/g)).toHaveLength(25);
    expect(next.html).toContain(`data-card="${ids[25]}"`);
  });

  it("says about how many when counting every row would be slow", async () => {
    EXACT.upTo = 50;
    const page = await b.part(address, "/a/contracts/table?sheet=contracts");
    expect(page.html).toContain("Count about 230");
    expect(page.html).not.toContain("Sum $");
    expect(rowsIn(page.html)).toEqual(ids.slice(0, 100));
  });

  it("writes an estimate in plain words", () => {
    expect(countWords(12, false)).toBe("12");
    expect(countWords(10_234_567, true)).toBe("about 10.2M");
    expect(countWords(52_345, true)).toBe("about 52,300");
    expect(countWords(1_000_001, true)).toBe("about 1M");
  });
});
