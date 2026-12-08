import { afterAll, describe, expect, it } from "vitest";
import type { CapabilityFile, Rule } from "../appfile/file.ts";
import { connect } from "../db.ts";
import { schemaFor } from "../tables/apply.ts";
import { installApp, setupCompany } from "./company.ts";
import { validateFile } from "../appfile/validate.ts";
import { write } from "./write.ts";
import { datesFor, everyWords, isDue, nextDate, runRepeats } from "./repeats.ts";

// Ported from Bike 1's server/kernel/repeats.test.ts: the schedules unchanged, and rows that repeat added each
// morning through the write path. (History's sentences come with F10, the preview before Apply with F11.)

const sql = connect(process.env.FREEWHEEL_TEST_DATABASE_URL!);
afterAll(() => sql.end());
const ADA = "00000000-0000-4000-8000-0000000000e1";
const MAYA = "00000000-0000-4000-8000-0000000000e2";
// 06:00 in Chicago on a given day.
const six = (day: string) => new Date(`${day}T12:00:00Z`);
const SAVED = new Date("2026-11-08T16:00:00Z"); // Nov 8 in Chicago

const rent = (who: string, over: Partial<Rule["trigger"]> = {}, id = "rent"): Rule => ({
  id,
  text: "Every month on the 1st, add the office rent to Expenses: $2,400, Office, paid with the company card, for Ada.",
  reading: { when: "Every month on the 1st", then: "Add an expense: Office rent, $2,400" },
  trigger: { kind: "repeats", sheet: "expenses", every: { unit: "month", day: 1 }, ...over },
  actions: [{ kind: "create_row_in", target: { sheet: "expenses" }, map: { what: "Office rent", who, date: { ref: "today" }, amount: 240000, category: "office", paid_with: "company_card" } }],
  enabled: true,
});

// Spend's expenses, as the seed has them in short: a row without a receipt waits on whoever it is for.
const spend = (rules: Rule[], admin: string): CapabilityFile => ({
  name: "Spend",
  icon: "wallet",
  sheets: [
    {
      id: "expenses",
      name: "Expenses",
      kind: "list",
      titleColumn: "what",
      columns: [
        { id: "what", name: "What for", type: "text", required: true },
        { id: "who", name: "Who", type: "person", required: true, default: { kind: "creator" } },
        { id: "date", name: "Date", type: "date", required: true },
        { id: "amount", name: "Amount", type: "money", required: true },
        { id: "category", name: "Category", type: "choice", options: [{ id: "office", name: "Office" }, { id: "travel", name: "Travel" }] },
        { id: "paid_with", name: "Paid with", type: "choice", options: [{ id: "own_card", name: "My own card" }, { id: "company_card", name: "Company card" }] },
        { id: "receipt", name: "Receipt", type: "file" },
        { id: "status", name: "Status", type: "step" },
      ],
      steps: [{ id: "needs_receipt", name: "Needs a receipt", start: true }, { id: "submitted", name: "Submitted" }, { id: "paid", name: "Paid", end: "final" }],
    },
  ],
  roles: [
    { id: "finance", name: "Finance", members: { kind: "people", people: [admin] }, can: ["see", "add", "edit", "delete", "move_steps", "customize"], scope: "all" },
    { id: "everyone", name: "Everyone", members: { kind: "everyone" }, can: ["see", "add", "edit"], scope: "own", scopeColumns: { expenses: { column: "who" } } },
  ],
  rules: [
    {
      id: "receipt",
      text: "An expense without its receipt waits on its person to attach it.",
      reading: { when: "w", then: "t" },
      trigger: { kind: "row_created", sheet: "expenses" },
      condition: { op: "empty", args: [{ col: "receipt" }] },
      actions: [{ kind: "ask_person", column: "who", until: "receipt", label: "Attach the receipt" }],
      enabled: true,
    },
    ...rules,
  ],
  later: [],
});

async function company(name: string, rules: Rule[], file?: CapabilityFile) {
  await sql.unsafe(`drop schema if exists ${schemaFor(name)} cascade`);
  await setupCompany(sql, name, [{ id: ADA, name: "Ada Admin", email: "ada@repeats.example", admin: true }, { id: MAYA, name: "Maya Chen", email: "maya@repeats.example" }], { timeZone: "America/Chicago" });
  await installApp(sql, name, { key: "spend", id: "spend", file: file ?? spend(rules, ADA) }, ADA, SAVED);
}
const tick = (name: string, day: string) => runRepeats(sql, name, six(day));
const rows = (name: string) => sql.unsafe(`select * from ${schemaFor(name)}.spend__expenses order by __seq`);
const save = (name: string, rules: Rule[], at: Date) => installApp(sql, name, { key: "spend", id: "spend", file: spend(rules, ADA) }, ADA, at);

describe("schedules", () => {
  it("every month on a day, the 29th to 31st on a shorter month's last day", () => {
    const m31 = { unit: "month", day: 31 } as const;
    expect(datesFor(m31, "2027-01-01", "2027-05-31")).toEqual(["2027-01-31", "2027-02-28", "2027-03-31", "2027-04-30", "2027-05-31"]);
    expect(datesFor({ unit: "month", day: 29 }, "2028-02-01", "2028-03-31")).toEqual(["2028-02-29", "2028-03-29"]);
    expect(datesFor({ unit: "month", day: 1 }, "2026-11-08", "2027-02-02")).toEqual(["2026-12-01", "2027-01-01", "2027-02-01"]);
  });

  it("every week on a weekday, every year on a date (Feb 29 on Feb 28 in other years)", () => {
    expect(datesFor({ unit: "week", weekday: 1 }, "2026-11-01", "2026-11-30")).toEqual(["2026-11-02", "2026-11-09", "2026-11-16", "2026-11-23", "2026-11-30"]);
    expect(datesFor({ unit: "year", month: 3, day: 1 }, "2026-01-01", "2028-12-31")).toEqual(["2026-03-01", "2027-03-01", "2028-03-01"]);
    expect(isDue({ unit: "year", month: 2, day: 29 }, "2027-02-28")).toBe(true);
    expect(isDue({ unit: "year", month: 2, day: 29 }, "2028-02-28")).toBe(false);
  });

  it("names the next date, none after it ends, and reads in words", () => {
    expect(nextDate({ unit: "month", day: 1 }, "2026-11-08")).toBe("2026-12-01");
    expect(nextDate({ unit: "month", day: 1 }, "2026-11-08", "2026-11-30")).toBeNull();
    expect(everyWords({ unit: "month", day: 1 })).toBe("Every month on the 1st");
    expect(everyWords({ unit: "month", day: 22 })).toBe("Every month on the 22nd");
    expect(everyWords({ unit: "month", day: 13 })).toBe("Every month on the 13th");
    expect(everyWords({ unit: "week", weekday: 1 })).toBe("Every week on Monday");
    expect(everyWords({ unit: "year", month: 3, day: 1 })).toBe("Every year on Mar 1");
    expect(everyWords({ unit: "year", month: 3, day: 1 }, { dates: "dmy" } as never)).toBe("Every year on 1 Mar");
  });
});

describe("rows that repeat", () => {
  const C = "t-repeats";
  it("adds nothing before its first date, then the office rent on Dec 1, once", async () => {
    await company(C, [rent(ADA)]);
    expect(await tick(C, "2026-11-08")).toEqual({ added: 0 });
    expect(await tick(C, "2026-11-30")).toEqual({ added: 0 });
    expect(await tick(C, "2026-12-01")).toEqual({ added: 1 });
    expect(await tick(C, "2026-12-01")).toEqual({ added: 0 });
    expect(await tick(C, "2026-12-15")).toEqual({ added: 0 });
    const [row, ...more] = await rows(C);
    expect(more).toHaveLength(0);
    expect(row).toMatchObject({ what: "Office rent", who: ADA, date: "2026-12-01", amount: 240000, category: "office", paid_with: "company_card", status: "needs_receipt", __created_by: null });
  });

  it("goes through the write path: the sheet's own rules run on the row it adds", async () => {
    const [row] = await rows(C);
    const asked = await sql.unsafe(`select person, label from ${schemaFor(C)}.waits where row_id = $1`, [row!.__id]);
    expect([...asked]).toEqual([{ person: ADA, label: "Attach the receipt" }]);
  });

  it("keeps one run naming the date and the row", async () => {
    const [row] = await rows(C);
    const runs = await sql.unsafe(`select row_id, on_date, did from ${schemaFor(C)}.rule_runs where rule = 'rent'`);
    expect([...runs]).toEqual([{ row_id: row!.__id, on_date: "2026-12-01", did: "added Expenses/Office rent" }]);
  });

  it("catches up a missed stretch, one row per date, each dated its own day", async () => {
    expect(await tick(C, "2027-02-02")).toEqual({ added: 2 });
    expect((await rows(C)).map((r) => r.date).sort()).toEqual(["2026-12-01", "2027-01-01", "2027-02-01"]);
    const runs = await sql.unsafe(`select on_date from ${schemaFor(C)}.repeat_runs order by on_date`);
    expect(runs.map((r) => r.on_date)).toEqual(["2026-12-01", "2027-01-01", "2027-02-01"]);
  });

  it("is never seen by someone the rows aren't for", async () => {
    const [row] = await rows(C);
    const maya = { company: C, person: MAYA, way: "screen" as const, today: "2027-02-02" };
    await expect(write(sql, maya, [{ kind: "change", app: "spend", sheet: "expenses", row: row!.__id as string, values: { what: "Mine" } }])).rejects.toThrow("That row doesn't exist, or you can't see it.");
  });

  it("never adds in another company", async () => {
    await company("t-repeats-other", [rent(ADA)]);
    await tick(C, "2027-02-02");
    expect(await rows("t-repeats-other")).toHaveLength(0);
  });

  it("stops when turned off, and when removed", async () => {
    await save(C, [{ ...rent(ADA), enabled: false }], six("2027-02-10"));
    expect(await tick(C, "2027-03-02")).toEqual({ added: 0 });
    await save(C, [], six("2027-03-10"));
    expect(await tick(C, "2027-04-02")).toEqual({ added: 0 });
  });

  it("weekly and yearly rules add on their dates; an end date stops it; the same days give the same rows", async () => {
    const run = async (name: string) => {
      await company(name, [
        { ...rent(ADA, { every: { unit: "week", weekday: 1 }, ends: "2026-11-23" }, "weekly"), text: "Every Monday until Nov 23, add the office rent." },
        { ...rent(ADA, { every: { unit: "year", month: 3, day: 1 } }, "yearly"), text: "Every year on Mar 1, add the office rent." },
      ]);
      await tick(name, "2026-12-01");
      await tick(name, "2027-03-05");
      return (await rows(name)).map((r) => r.date).sort();
    };
    const first = await run("t-repeats-a");
    expect(first).toEqual(["2026-11-09", "2026-11-16", "2026-11-23", "2027-03-01"]);
    expect(await run("t-repeats-b")).toEqual(first);
  });

  it("a row the kernel refuses is kept as a run that says why, its date stays done, and the other rules go on", async () => {
    const name = "t-repeats-c";
    const file = spend([rent(ADA, {}, "rent"), { ...rent(ADA, {}, "nights"), text: "Every month on the 1st, book 12 nights." }], ADA);
    file.sheets[0]!.columns.push({ id: "nights", name: "Nights", type: "number", max: 10 });
    (file.rules[2]!.actions[0] as { map: Record<string, unknown> }).map.nights = 12;
    await company(name, [], file);
    expect(await tick(name, "2026-12-01")).toEqual({ added: 1 });
    expect(await tick(name, "2026-12-01")).toEqual({ added: 0 });
    expect((await rows(name)).map((r) => r.nights ?? null)).toEqual([null]);
    const [refused] = await sql.unsafe(`select row_id, on_date, did, stopped from ${schemaFor(name)}.rule_runs where rule = 'nights'`);
    expect(refused).toEqual({ row_id: null, on_date: "2026-12-01", did: "nothing added", stopped: "Nights must be at most 10." });
  });
});

describe("refused when saved", () => {
  const ADA = "11111111-1111-4111-8111-111111111111";
  const people = new Set([ADA]);
  const check = (rule: Rule) => {
    const r = validateFile(spend([rule], ADA), { people });
    return r.ok ? [] : r.errors;
  };
  const base = rent(ADA);
  const withMap = (map: Record<string, unknown>) => ({ ...base, actions: [{ kind: "create_row_in" as const, target: { sheet: "expenses" }, map: map as never }] });
  const { who: _who, amount: _amount, ...rest } = (base.actions[0] as { map: Record<string, unknown> }).map;

  it("accepts the office rent", () => expect(check(base)).toEqual([]));

  it("a row it can't add: a required column, or whoever adds it, left empty", () => {
    expect(check(withMap({ ...rest, who: ADA }))).toEqual([expect.stringContaining("leaves Amount empty, and Expenses needs it.")]);
    expect(check(withMap({ ...rest, amount: 1 }))).toEqual([expect.stringContaining("leaves Who empty; a repeating rule adds rows for nobody, so say who.")]);
  });

  it("a value read from a row it doesn't have, a condition, another sheet, a missing schedule", () => {
    expect(check(withMap({ ...rest, who: ADA, amount: { col: "amount" } }))).toEqual([expect.stringContaining("fills Amount from a row, but a repeating rule has no row; give the value itself.")]);
    expect(check({ ...base, condition: true })).toEqual([expect.stringContaining("has a condition")]);
    expect(check({ ...base, actions: [{ kind: "notify", people: [ADA], message: "Rent" }] })).toEqual([expect.stringContaining("all it can do is add rows to Expenses.")]);
    expect(check({ ...base, trigger: { kind: "repeats", sheet: "expenses" } })).toEqual([expect.stringContaining("doesn't say how often.")]);
    expect(check({ ...base, trigger: { kind: "repeats", sheet: "expenses", every: { unit: "year", month: 2, day: 30 } } })).toEqual([expect.stringContaining("a day that month doesn't have.")]);
    expect(check({ ...base, trigger: { ...base.trigger, starts: "2027-01-01", ends: "2026-12-01" } })).toEqual([expect.stringContaining("ends before it starts.")]);
  });

  it("a person who isn't in People, a choice the column doesn't have", () => {
    expect(check(withMap({ ...rest, who: "22222222-2222-4222-8222-222222222222", amount: 1 }))).toEqual([expect.stringContaining("someone who isn't in People.")]);
    expect(check(withMap({ ...rest, who: ADA, amount: 1, category: "rent" }))).toEqual([expect.stringContaining("a choice it doesn't have.")]);
  });

  it("a schedule on any other rule", () => {
    expect(check({ ...base, trigger: { kind: "row_created", sheet: "expenses", every: { unit: "month", day: 1 } } })).toContain("Rule “Every month on the 1st, add the office rent to Expenses: $2,400, Office, paid with the company card, for Ada.”: has a schedule, which only a repeating rule can.");
  });
});
