import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { fernwoodFiles, fernwoodNames, fernwoodPerson } from "../../test/fernwood.ts";
import { withProvider } from "../ai/gateway.ts";
import type { Provider } from "../ai/providers/types.ts";
import { connect } from "../db.ts";
import { installApps, setupCompany, type Person } from "../kernel/company.ts";
import { filterWordsInput } from "../kernel/filter-words.ts";
import { asPerson, listRows, sheetTotals } from "../kernel/reads.ts";
import type { Call } from "../kernel/call.ts";
import { write, type Ctx } from "../kernel/write.ts";
import { schemaFor } from "../tables/apply.ts";
import { q } from "../tables/ddl.ts";
import { wordsToFilters } from "./words.ts";

// Filters in plain words with filter-words@1's answers recorded by Bike 1 (Bike 1's server/filters/words.replay.test.ts):
// each request on Fernwood, as Wade on Oct 27, 2026, becomes the right filters on the sheet's columns, and the rows
// they show are the right ones. Fernwood's people (in the order Bike 1's seed adds them, with their teams) and apps
// are as Bike 1 has them, so each request is the one it recorded; the rows are added here, as few as each test needs.
// “expenses from Engineering this quarter” is answered by a stand-in giving Bike 1's recorded answer, since that
// recording names a person by a name kept out of the open files.

const FILTER_WORDS = [
  { sheet: "contracts", text: "renewing next month over $20,000" },
  { sheet: "contracts", text: "Rita's active contracts" },
  { sheet: "expenses", text: "expenses from Engineering this quarter" },
  { sheet: "expenses", text: "the ones with a receipt" },
] as const;

const sql = connect(process.env.FREEWHEEL_TEST_DATABASE_URL!);
const C = "t-filter-words-replay";
const NOW = new Date("2026-10-27T15:00:00Z");
const files = fernwoodFiles();
const appOf = (name: string) => [...files].find(([, f]) => f.name === name)![0];
const caps = { contracts: appOf("Customer contracts"), expenses: appOf("Spend") };
// Bike 1's Fernwood people in the order its seed adds them, by first name, with their teams.
const TEAMS: [string, string][] = [
  ["Wade", "Leadership"],
  ["Priya", "Engineering"],
  ["Maya", "Engineering"],
  ["Omar", "Engineering"],
  ["Kim", "Engineering"],
  ["Ana", "Engineering"],
  ["Dev", "Growth"],
  ["Rita", "Growth"],
  ["Leo", "Growth"],
  ["Nina", "Growth"],
  ["Krishna", "Operations"],
  ["Jon", "Operations"],
  ["Aisha", "Operations"],
  ["Lena", "Finance"],
];
const fullName = (first: string) => [...fernwoodNames().values()].find((n) => n.split(" ")[0] === first)!;
const id = (first: string) => fernwoodPerson(fullName(first));
const WADE = id("Wade");
const ctx = (who: string, now = NOW): Ctx => ({ company: C, person: who, way: "screen", today: now.toISOString().slice(0, 10), now });
const asWade = <T>(fn: (call: Call) => Promise<T>) => asPerson(sql, C, WADE, NOW, fn);

// Bike 1's recorded answer to “expenses from Engineering this quarter” (filter-words@1/ffef423c2ca9d825).
const engineering: Provider = {
  call: async () => ({
    model: "claude-haiku-5-5",
    text: JSON.stringify({
      filters: [
        { column: "Who", op: "in", values: ["Priya", "Maya", "Omar", "Kim", "Ana"].map(fullName), text: null, from: null, to: null },
        { column: "Date", op: "between", values: null, text: null, from: "2026-10-01", to: "2026-12-31" },
      ],
      could_not: [],
    }),
    stop: "done",
    usage: { tokensIn: 1, tokensOut: 1, cacheRead: 0, cacheWrite: 0 },
    ms: 1,
  }),
};

const words = async (i: number) => {
  const w = FILTER_WORDS[i]!;
  const capId = caps[w.sheet];
  const prep = await asWade((call) => filterWordsInput(call, capId, w.sheet, w.text));
  const out = await wordsToFilters(prep, { sql, company: C, person: WADE, app: capId, now: () => NOW });
  if (!out.ok) throw new Error(out.error);
  return { ...out, capId, sheet: w.sheet };
};

beforeAll(async () => {
  vi.stubEnv("AI_MODEL_LARGE", "claude-sonnet-5-5");
  vi.stubEnv("AI_MODEL_SMALL", "claude-haiku-5-5");
  const S = q(schemaFor(C));
  await sql.unsafe(`drop schema if exists ${S} cascade`);
  const people: Person[] = TEAMS.map(([first]) => ({ id: id(first), name: fullName(first), email: `${first.toLowerCase()}@fernwood.dev`, admin: first === "Wade" }));
  await setupCompany(sql, C, people, { timeZone: "America/Chicago" });
  await sql.unsafe(`update ${S}.company set name = 'Fernwood Labs'`);
  for (const [first, team] of TEAMS) await sql.unsafe(`update ${S}.people set team = $2 where id = $1`, [id(first), team]);
  await installApps(sql, C, [...files].map(([appId, file], i) => ({ key: `a${i + 1}`, id: appId, file })), WADE, new Date("2026-08-12T09:00:00Z"));
  const contract = async (customer: string, value: number, renews: string, owner: string, to: string[] = []) => {
    const row = (await write(sql, ctx(WADE), [{ kind: "add", app: caps.contracts, sheet: "contracts", values: { customer, value, start: "2025-11-01", renews_on: renews, owner } }])).rows[0]!;
    for (const step of to) await write(sql, ctx(WADE), [{ kind: "move", app: caps.contracts, sheet: "contracts", row, step }]);
  };
  // Renewing in November over $20,000: Acme Health and Northwind; Orbit Health is under, Brightline renews later.
  await contract("Acme Health", 2_880_000, "2026-11-12", WADE);
  await contract("Northwind", 3_840_000, "2026-11-28", id("Krishna"));
  await contract("Orbit Health", 1_440_000, "2026-11-20", WADE);
  await contract("Brightline", 5_760_000, "2027-02-03", id("Krishna"));
  // Rita's: three Active, one only Signed.
  for (const customer of ["Fieldstone", "Kova", "Pinecone Labs"]) await contract(customer, 1_080_000, "2027-03-10", id("Rita"), ["signed", "active"]);
  await contract("Harbor Dental", 960_000, "2027-04-01", id("Rita"), ["signed"]);
  // Expenses this quarter from Engineering and from Growth.
  for (const [first, what] of [["Maya", "Cloud credits"], ["Omar", "Design tool"], ["Dev", "Ads"]] as const)
    await write(sql, ctx(id(first)), [{ kind: "add", app: caps.expenses, sheet: "expenses", values: { what, amount: 12_000, date: "2026-10-14" } }]);
}, 120_000);
afterAll(async () => {
  vi.unstubAllEnvs();
  await sql.end();
});

describe("filters in plain words", () => {
  it("“renewing next month over $20,000”: Renews on in November, value from $20,000", async () => {
    const out = await words(0);
    expect(out.filters).toEqual([
      { column: "renews_on", op: "between", from: "2026-11-01", to: "2026-11-30" },
      { column: "value", op: "between", from: 2_000_000, to: null },
    ]);
    const rows = await asWade((call) => listRows(call, out.capId, out.sheet, { filters: out.filters }));
    expect(rows.map((r) => r.data.customer).sort()).toEqual(["Acme Health", "Northwind"]);
  });

  it("“Rita's active contracts”: her, and Active", async () => {
    const out = await words(1);
    expect(out.filters.map((f) => [f.column, f.op])).toEqual([["owner", "in"], ["status", "in"]]);
    const rows = await asWade((call) => listRows(call, out.capId, out.sheet, { filters: out.filters }));
    expect(rows.map((r) => r.data.customer).sort()).toEqual(["Fieldstone", "Kova", "Pinecone Labs"]);
  });

  it("“expenses from Engineering this quarter”: Engineering's people, Oct 1 – Dec 31", async () => {
    const out = await withProvider(engineering, () => words(2));
    expect(out.filters[1]).toEqual({ column: "date", op: "between", from: "2026-10-01", to: "2026-12-31" });
    const totals = await asWade((call) => sheetTotals(call, out.capId, out.sheet, { filters: out.filters }));
    expect(totals.count).toBeGreaterThan(0);
  });

  it("“the ones with a receipt”: no filter, and why in plain words", async () => {
    const out = await words(3);
    expect(out.filters).toEqual([]);
    expect(out.couldNot).toEqual(["Bike can't filter by whether a receipt is attached."]);
  });
});
