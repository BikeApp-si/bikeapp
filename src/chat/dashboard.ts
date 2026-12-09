// Dashboards from a prompt (G3). The designer proposes a dashboard from an admin's words; the kernel checks every tile
// against the apps the admin can see, sends the problems back once, and keeps what passes as a draft for the admin's
// Save. The summary is written by a small prompt from the numbers the kernel worked out for the person who clicked
// Refresh summary, checked number by number and kept with when it was written. AI proposes, Bike checks: the AI never
// computes a number here, and opening a dashboard never asks it anything.
import type postgres from "postgres";
import { AiError, ask, TRY_AGAIN, type Who as AiWho } from "../ai/gateway.ts";
import { dashboardDesigner } from "../ai/prompts/dashboard-designer@1.ts";
import { dashboardSummary } from "../ai/prompts/dashboard-summary@1.ts";
import { checkSpec } from "../kernel/dashboard/check.ts";
import { toDraftTiles, toSpec, type DashboardSpec } from "../kernel/dashboard/spec.ts";
import { getDashboard, keepSummary, saveDraft, type Dashboard, type Who } from "../kernel/dashboard/store.ts";
import { computeTiles } from "../kernel/dashboard/tiles.ts";
import { asPerson } from "../kernel/reads.ts";
import { mustBeAdmin } from "../kernel/report/store.ts";
import { checkSentence, tidyBold } from "../kernel/report/view.ts";
import { companyFormats } from "../kernel/settings.ts";
import { contextFor } from "./report.ts";

const nowOf = (w: Who) => w.now ?? new Date();
const aiWho = (sql: postgres.Sql, w: Who): AiWho => ({ sql, company: w.company, person: w.person, ...(w.now ? { now: () => w.now! } : {}) });

// An admin's words → a draft waiting on Save. of: the dashboard the words change. Returns the draft's id.
export async function designDashboard(sql: postgres.Sql, w: Who, request: string, of: string | null): Promise<string> {
  await sql.begin((tx) => mustBeAdmin(tx, w));
  const words = request.trim();
  if (!words) throw new AiError("Say what the dashboard should show.");
  const current = of ? await sql.begin((tx) => getDashboard(tx, w, of)) : null;
  const cx = await contextFor(sql, w);
  let spec: DashboardSpec | null = null;
  const out = await ask(
    dashboardDesigner,
    {
      company: cx.company,
      today: cx.today,
      user: cx.user,
      capabilities: cx.capabilities,
      facts: cx.facts,
      people: cx.people,
      current: current ? { title: current.title, tiles: toDraftTiles(current.spec) } : null,
      request: words,
      formats: cx.formats,
    },
    aiWho(sql, w),
    {
      check: (o) => {
        const t = toSpec(o.tiles);
        if (!t.spec) return t.problems;
        spec = t.spec;
        return checkSpec(t.spec, cx.visible);
      },
    },
  );
  const checked = spec as DashboardSpec | null;
  if (!checked) throw new AiError(TRY_AGAIN);
  return sql.begin((tx) => saveDraft(tx, w, { dashboard: current?.id ?? null, prompt: words, title: out.title, spec: checked }));
}

// The tiles as this person sees them, worked out now with their own access. No AI.
export async function tilesFor(sql: postgres.Sql, w: Who, spec: DashboardSpec) {
  const formats = await companyFormats(sql, w.company);
  const now = nowOf(w);
  return asPerson(sql, w.company, w.person, now, async (call) => ({ ...(await computeTiles(call, spec, formats, now)), today: call.setup.today }));
}

// Refresh summary: written from this person's own numbers, once per click, and kept for them.
export async function refreshSummary(sql: postgres.Sql, w: Who, id: string): Promise<Dashboard> {
  const d = await sql.begin((tx) => getDashboard(tx, w, id));
  const { numbers, allowed, today } = await tilesFor(sql, w, d.spec);
  const formats = await companyFormats(sql, w.company);
  [today, d.title].flatMap((s) => s.match(/\d+/g) ?? []).forEach((n) => allowed.add(Number(n)));
  const out = await ask(dashboardSummary, { title: d.title, today, tiles: numbers, formats }, aiWho(sql, w), { check: (o) => checkSentence(o.summary, allowed), building: false });
  await sql.begin((tx) => keepSummary(tx, w, d, tidyBold(out.summary)));
  return d;
}
