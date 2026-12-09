import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { ID, seedSales, TODAY } from "../../../test/dashboards.ts";
import { NoModel, useProvider } from "../../ai/gateway.ts";
import { EXAMPLE } from "../../ai/prompts/dashboard-designer@1.ts";
import type { ProviderRequest } from "../../ai/providers/types.ts";
import { designDashboard, refreshSummary, tilesFor } from "../../chat/dashboard.ts";
import { connect } from "../../db.ts";
import { schemaFor } from "../../tables/apply.ts";
import { eventsOf } from "../events.ts";
import { asPerson } from "../reads.ts";
import { visibleFiles } from "../report/run.ts";
import { checkSpec } from "./check.ts";
import { toSpec, type DashboardSpec, type DraftTile } from "./spec.ts";
import { deleteDashboard, getDashboard, getDraft, goBackTo, listDashboards, renameDashboard, restoreDashboard, saveDashboard, summaryOf, versionsOf } from "./store.ts";
import type { TileView } from "./tiles.ts";

// G3 in the kernel: the dashboard the AI proposes is only a spec of report queries; the kernel checks each against the
// apps the admin can see (sending the problems back once), keeps it as a draft until Save, and works out every number
// for each viewer with their own access. Saves, renames and deletes are on record; the summary is written from the
// numbers the kernel gave, checked number by number, once per click.

const sql = connect(process.env.FREEWHEEL_TEST_DATABASE_URL!);
const C = "t-dashboards";
const as = (person: string) => ({ company: C, person, now: TODAY });
const sent: ProviderRequest[] = [];
let answers: unknown[] = [];

// The example's tiles, plus one over Payroll, which only Ada sees.
const PAY: DraftTile = {
  kind: "kpi",
  title: "Total pay",
  size: "small",
  value: "Pay",
  compare: null,
  series: [],
  query: { from: [{ capability: "Payroll", sheet: "Pay" }], join: [], where: null, group_by: [], measures: [{ fn: "sum", source: "Pay", column: "Pay.Amount", where: null, as: "Pay", hidden: false }], computed: [], order_by: [], limit: null },
};
const ANSWER = { title: EXAMPLE.title, tiles: [...EXAMPLE.tiles, PAY] };
const spec = (tiles: DraftTile[]) => toSpec(tiles).spec as DashboardSpec;
const visible = (person: string) => asPerson(sql, C, person, TODAY, visibleFiles);
const tile = (tiles: TileView[], title: string) => tiles.find((t) => t.title === title)!;
const kpi = (tiles: TileView[], title: string) => {
  const t = tile(tiles, title);
  return t.state === "shown" ? t.kpi : t.state;
};

beforeAll(async () => {
  vi.stubEnv("AI_MODEL_LARGE", "claude-opus-5-5");
  vi.stubEnv("AI_MODEL_SMALL", "claude-haiku-5-5");
  await seedSales(sql, C);
  useProvider({
    call: async (req) => {
      sent.push(req);
      const a = answers.shift();
      if (a instanceof Error) throw a;
      return { model: "claude-opus-5-5", text: JSON.stringify(a), stop: "done", usage: { tokensIn: 1, tokensOut: 1, cacheRead: 0, cacheWrite: 0 }, ms: 1 };
    },
  });
}, 60_000);
beforeEach(() => {
  sent.length = 0;
});
afterAll(async () => {
  useProvider(null);
  vi.unstubAllEnvs();
  await sql.end();
});

describe("the kernel's check of a proposed dashboard", () => {
  it("passes the example as Ada sees the apps", async () => {
    expect(checkSpec(spec(ANSWER.tiles), await visible(ID.ada))).toEqual([]);
  });

  it("says each tile's problems in plain words", async () => {
    const [openDeals, won, byStage, line, table, summary] = EXAMPLE.tiles as [DraftTile, DraftTile, DraftTile, DraftTile, DraftTile, DraftTile];
    const bad = spec([
      { ...openDeals, value: "Deals open" },
      { ...won, compare: "Last month", query: { ...won.query!, group_by: [{ column: "Deals.Stage", by: "value" }] } },
      { ...byStage, series: [{ column: "Amount", role: "measure" }] },
      { ...line, query: { ...line.query!, group_by: [{ column: "Deals.Stage", by: "value" }] } },
      { ...table, query: { ...table.query!, limit: null } },
      summary,
      summary,
      { ...openDeals, title: "Lost", query: { ...openDeals.query!, from: [{ capability: "Sales CRM", sheet: "Deals" }], where: JSON.stringify({ op: "eq", args: [{ col: "Deals.Reason" }, "Price"] }) } },
    ]);
    const problems = checkSpec(bad, await visible(ID.ada));
    expect(problems).toEqual([
      "“Open deals”: Show one of its columns (Open deals) as the number.",
      "“Won this month”: A number has no groups, or groups by one month column only.",
      "“Won this month”: “Last month” needs the query grouped by month.",
      "“Open deals by stage”: The chart draws “Amount”, which isn't one of its columns.",
      "“Deals won by month”: A line shows time: group by month, or draw bars.",
      "“Five biggest open deals”: A small table shows at most 10 rows: set its limit.",
      "“Lost”: Deals has no column “Reason”.",
      "Give a dashboard one summary at most.",
    ]);
  });

  it("refuses a tile over an app the admin can't see", async () => {
    // Ben is an admin, but Payroll is Ada's alone.
    expect(checkSpec(spec([PAY]), await visible(ID.ben))[0]).toBe("“Total pay”: There is no app “Payroll” you can see.");
  });
});

describe("every viewer's numbers are their own", () => {
  const s = () => spec(ANSWER.tiles);

  it("Ada, who sees every deal, gets the company's numbers", async () => {
    const { tiles } = await tilesFor(sql, as(ID.ada), s());
    expect(kpi(tiles, "Open deals")).toEqual({ value: "3", compare: null });
    expect(kpi(tiles, "Won this month")).toEqual({ value: "$65,000", compare: { label: "Last month", value: "$10,000", change: "up 550%" } });
    expect(kpi(tiles, "Total pay")).toEqual({ value: "$9,000", compare: null });
    const table = tile(tiles, "Five biggest open deals");
    expect(table.state === "shown" && table.table!.rows.map((r) => r[0])).toEqual(["Globex", "Hooli", "Initech"]);
    const bars = tile(tiles, "Open deals by stage");
    // Groups as the sheet's rows come, as a report's are.
    expect(bars.state === "shown" && bars.chart!.labels).toEqual(["Proposal", "Qualified", "Lead"]);
  });

  it("Maya, who sees only her own deals, gets numbers over only those, and nothing of Payroll", async () => {
    const { tiles } = await tilesFor(sql, as(ID.maya), s());
    expect(kpi(tiles, "Open deals")).toEqual({ value: "2", compare: null });
    expect(kpi(tiles, "Won this month")).toEqual({ value: "$40,000", compare: { label: "Last month", value: "$10,000", change: "up 300%" } });
    expect(tile(tiles, "Total pay")).toMatchObject({ state: "hidden", why: "Nothing here you can see." });
    const table = tile(tiles, "Five biggest open deals");
    expect(table.state === "shown" && table.table!.rows.map((r) => r[0])).toEqual(["Hooli", "Initech"]);
  });

  it("Omar gets his: a month with no wins counts as none", async () => {
    const { tiles } = await tilesFor(sql, as(ID.omar), s());
    expect(kpi(tiles, "Open deals")).toEqual({ value: "1", compare: null });
    expect(kpi(tiles, "Won this month")).toEqual({ value: "$25,000", compare: { label: "Last month", value: "$0", change: null } });
  });
});

describe("made from a prompt, saved only on Save", () => {
  let draftId = "";
  let shared = "";

  it("sends a tile the kernel can't use back once, then keeps the proposal as a draft; nothing is saved", async () => {
    const wrong = { ...ANSWER, tiles: ANSWER.tiles.map((t) => (t.title === "Open deals" ? { ...t, value: "Deals open" } : t)) };
    answers = [wrong, ANSWER];
    draftId = await designDashboard(sql, as(ID.ada), "A sales dashboard with our pay total.", null);
    const designer = sent.filter((r) => r.prompt === "dashboard-designer@1");
    expect(designer).toHaveLength(2);
    expect(designer[1]!.retry?.problems).toEqual(["“Open deals”: Show one of its columns (Open deals) as the number."]);
    // The designer is told the structure and counts, never a row.
    for (const r of designer) for (const name of ["Northwind", "Globex", "Hooli"]) expect(JSON.stringify([r.context, r.message])).not.toContain(name);
    expect((await sql.begin((tx) => getDraft(tx, as(ID.ada), draftId))).title).toBe("Sales");
    expect(await sql.begin((tx) => listDashboards(tx, as(ID.ada)))).toEqual([]);
    expect(await eventsOf(sql, C, { event: ["dashboard.saved"] })).toEqual([]);
  });

  it("is only for admins, and a draft is its admin's alone", async () => {
    answers = [ANSWER];
    await expect(designDashboard(sql, as(ID.maya), "A sales dashboard.", null)).rejects.toThrow("Only admins can do that.");
    expect(sent).toEqual([]);
    await expect(sql.begin((tx) => getDraft(tx, as(ID.ben), draftId))).rejects.toThrow("That preview isn't there any more. Ask again.");
  });

  it("Save checks it again, keeps it shared with everyone, and puts it on record", async () => {
    shared = await sql.begin(async (tx) => saveDashboard(tx, as(ID.ada), draftId, true, await visible(ID.ada)));
    const d = await sql.begin((tx) => getDashboard(tx, as(ID.maya), shared));
    expect(d).toMatchObject({ title: "Sales", shared: true, version: 1, makerName: "Ada Lovelace" });
    const [e] = await eventsOf(sql, C, { event: ["dashboard.saved"] });
    expect(e).toMatchObject({ who: ID.ada, details: { dashboard: "“Sales”", version: 1, tiles: 7, seenBy: "everyone" } });
    // Saved once: the draft is used.
    await expect(sql.begin(async (tx) => saveDashboard(tx, as(ID.ada), draftId, true, await visible(ID.ada)))).rejects.toThrow("That preview isn't there any more.");
  });

  it("a Save by an admin who can't see one of its apps is refused", async () => {
    answers = [ANSWER];
    const draft = await designDashboard(sql, as(ID.ada), "The same again.", null);
    await expect(sql.begin(async (tx) => saveDashboard(tx, as(ID.ada), draft, true, await visible(ID.ben)))).rejects.toThrow("“Total pay”: There is no app “Payroll” you can see.");
  });

  it("a change shows as a draft of the next version; Ben can't keep Ada's to himself", async () => {
    answers = [{ title: "Sales", tiles: EXAMPLE.tiles.slice(0, 2) }];
    const draft = await designDashboard(sql, as(ID.ben), "Only the two numbers.", shared);
    expect(sent[0]!.message).toContain("The current dashboard:");
    expect((await sql.begin((tx) => getDashboard(tx, as(ID.ada), shared))).spec.tiles).toHaveLength(7);
    await expect(sql.begin(async (tx) => saveDashboard(tx, as(ID.ben), draft, false, await visible(ID.ben)))).rejects.toThrow("Only Ada Lovelace can keep this dashboard to themselves.");
    await sql.begin(async (tx) => saveDashboard(tx, as(ID.ben), draft, true, await visible(ID.ben)));
    expect(await sql.begin((tx) => getDashboard(tx, as(ID.maya), shared))).toMatchObject({ version: 2, spec: { tiles: [{ title: "Open deals" }, { title: "Won this month" }] } });
  });

  it("one kept to its maker is hers alone", async () => {
    answers = [{ title: "My pipeline", tiles: EXAMPLE.tiles.slice(0, 1) }];
    const draft = await designDashboard(sql, as(ID.ada), "Just open deals, for me.", null);
    const mine = await sql.begin(async (tx) => saveDashboard(tx, as(ID.ada), draft, false, await visible(ID.ada)));
    expect((await sql.begin((tx) => listDashboards(tx, as(ID.ada)))).map((d) => d.title)).toEqual(["My pipeline", "Sales"]);
    for (const p of [ID.ben, ID.maya]) {
      expect((await sql.begin((tx) => listDashboards(tx, as(p)))).map((d) => d.title)).toEqual(["Sales"]);
      await expect(sql.begin((tx) => getDashboard(tx, as(p), mine))).rejects.toThrow("That dashboard doesn't exist.");
    }
  });

  it("renames and deletes on record; a deleted one is kept in the record, gone from the list", async () => {
    await expect(sql.begin((tx) => renameDashboard(tx, as(ID.maya), shared, "Mine"))).rejects.toThrow("Only admins can do that.");
    await sql.begin((tx) => renameDashboard(tx, as(ID.ada), shared, "Sales this month"));
    await sql.begin((tx) => deleteDashboard(tx, as(ID.ada), shared));
    expect((await sql.begin((tx) => listDashboards(tx, as(ID.maya)))).map((d) => d.title)).toEqual([]);
    expect((await eventsOf(sql, C, { event: ["dashboard.renamed", "dashboard.deleted"] })).map((e) => [e.event, e.details])).toEqual([
      ["dashboard.renamed", { from: "Sales", to: "Sales this month" }],
      ["dashboard.deleted", { dashboard: "“Sales this month”" }],
    ]);
    const [kept] = await sql.unsafe(`select title, removed_by from "${schemaFor(C)}".dashboards where id = $1`, [shared]);
    expect(kept).toMatchObject({ title: "Sales this month", removed_by: ID.ada });
  });

  it("Undo brings a deleted one back for whoever saw it, on record", async () => {
    await expect(sql.begin((tx) => restoreDashboard(tx, as(ID.maya), shared))).rejects.toThrow("Only admins can do that.");
    await sql.begin((tx) => restoreDashboard(tx, as(ID.ada), shared));
    expect((await sql.begin((tx) => listDashboards(tx, as(ID.maya)))).map((d) => d.title)).toEqual(["Sales this month"]);
    const [e] = await eventsOf(sql, C, { event: ["dashboard.restored"] });
    expect(e).toMatchObject({ who: ID.ada, details: { dashboard: "“Sales this month”" } });
    await expect(sql.begin((tx) => restoreDashboard(tx, as(ID.ada), shared))).rejects.toThrow("That dashboard doesn't exist.");
  });

  it("keeps every saved version; going back makes the old tiles the next version, nothing lost", async () => {
    expect((await sql.begin((tx) => versionsOf(tx, as(ID.maya), shared))).map((v) => [v.version, v.tiles, v.savedBy])).toEqual([
      [2, 2, "Ben Carter"],
      [1, 7, "Ada Lovelace"],
    ]);
    await expect(sql.begin(async (tx) => goBackTo(tx, as(ID.maya), shared, 1, await visible(ID.maya)))).rejects.toThrow("Only admins can do that.");
    // Version 1 has the pay tile, which Ben can't see: going back as Ben is refused, as its Save would be.
    await expect(sql.begin(async (tx) => goBackTo(tx, as(ID.ben), shared, 1, await visible(ID.ben)))).rejects.toThrow("There is no app “Payroll” you can see.");
    await sql.begin(async (tx) => goBackTo(tx, as(ID.ada), shared, 1, await visible(ID.ada)));
    const d = await sql.begin((tx) => getDashboard(tx, as(ID.ada), shared));
    expect(d).toMatchObject({ version: 3, title: "Sales", shared: true });
    expect(d.spec.tiles).toHaveLength(7);
    expect((await sql.begin((tx) => versionsOf(tx, as(ID.ada), shared))).map((v) => v.version)).toEqual([3, 2, 1]);
    const [e] = await eventsOf(sql, C, { event: ["dashboard.went-back"] });
    expect(e).toMatchObject({ details: { dashboard: "“Sales”", to: 1, version: 3 } });
    // Versions can't be changed or removed.
    await expect(sql.begin(async (tx) => { await tx.unsafe(`set local role freewheel_app`); await tx.unsafe(`delete from "${schemaFor(C)}".dashboard_versions`); })).rejects.toThrow("permission denied");
  });
});

describe("the summary", () => {
  let id = "";
  beforeAll(async () => {
    answers = [ANSWER];
    const draft = await designDashboard(sql, as(ID.ada), "Sales.", null);
    id = await sql.begin(async (tx) => saveDashboard(tx, as(ID.ada), draft, true, await visible(ID.ada)));
  });

  it("is written from the viewer's own numbers, a made-up number sent back once, and kept for them alone", async () => {
    answers = [{ summary: "Won **$70,000** this month." }, { summary: "Won **$40,000** this month, up from $10,000 last month; 2 deals are open." }];
    await refreshSummary(sql, as(ID.maya), id);
    const [first, second] = sent;
    expect(first!.prompt).toBe("dashboard-summary@1");
    // Maya's numbers, not the company's.
    expect(first!.message).toContain("$40,000");
    expect(first!.message).not.toContain("$65,000");
    expect(first!.message).not.toContain("$9,000");
    expect(second!.retry?.problems).toEqual(["70,000 isn't in the table, its totals or rows read; use only those."]);
    const d = await sql.begin((tx) => getDashboard(tx, as(ID.maya), id));
    expect(await sql.begin((tx) => summaryOf(tx, as(ID.maya), d))).toMatchObject({ text: "Won **$40,000** this month, up from $10,000 last month; 2 deals are open.", writtenAt: TODAY });
    expect(await sql.begin((tx) => summaryOf(tx, as(ID.ada), d))).toBeNull();
  });

  it("opening a dashboard never asks the AI; with no AI the tiles are all there and only the summary waits", async () => {
    answers = [new NoModel()];
    await expect(refreshSummary(sql, as(ID.ada), id)).rejects.toThrow(NoModel);
    sent.length = 0;
    const d = await sql.begin((tx) => getDashboard(tx, as(ID.ada), id));
    const { tiles } = await tilesFor(sql, as(ID.ada), d.spec);
    expect(sent).toEqual([]);
    expect(tiles.filter((t) => t.state === "shown")).toHaveLength(6);
  });
});
