// Dashboards (G3): the ones this person may open (shared with everyone, or their own), a dashboard as a grid of tiles
// whose numbers the kernel works out with the viewer's own access, and, for admins, a prompt box to make one or change
// one. The AI's proposal shows as a preview; nothing is saved until Save. The summary is written only when a person
// clicks Refresh summary; opening a dashboard never calls the AI, so it shows every tile when the AI is down.
import type { Child } from "hono/jsx";
import { AiError, NoModel } from "../../ai/gateway.ts";
import { designDashboard, refreshSummary, tilesFor } from "../../chat/dashboard.ts";
import { KernelError } from "../../kernel/company.ts";
import { deleteDashboard, getDashboard, getDraft, goBackTo, listDashboards, renameDashboard, restoreDashboard, saveDashboard, summaryOf, versionsOf, type Dashboard, type Who } from "../../kernel/dashboard/store.ts";
import type { TileView } from "../../kernel/dashboard/tiles.ts";
import { asPerson } from "../../kernel/reads.ts";
import { visibleFiles } from "../../kernel/report/run.ts";
import { when } from "../../kernel/report/view.ts";
import { companyFormats } from "../../kernel/settings.ts";
import { ReportChart, ReportTable, Rich } from "../../chat/report-view.tsx";
import { Icon, SystemIcon } from "../icons.tsx";
import { Button, cn, ErrorText, inputClass, Shell, TopBar } from "../kit.tsx";
import { company, person, type Ctx, type Deps, type RouteDef } from "../routes.ts";
import { CHECK, Grid, Head, ROW } from "../table/grid.tsx";
import { shellFor } from "./frame.tsx";

const who = (c: Ctx, d: Deps): Who => ({ company: company(c).address, person: person(c).id, now: d.now() });
const ICON = <SystemIcon page="dashboards" />;
const PRIMARY = "inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-[6px] bg-primary px-3.5 text-[15px] font-medium text-white hover:bg-primary-hover disabled:opacity-45";
const SPAN: Record<TileView["size"], string> = { small: "", medium: "md:col-span-2", large: "md:col-span-2 xl:col-span-4" };
export const NOT_SAVED = "Nothing is saved until you click Save.";
export const SUMMARY_WAITS = "The summary waits until the AI is back. Every number above is up to date.";

// A KernelError said in place; anything else is thrown on.
const plainly = <T,>(p: Promise<T>) => p.then((v) => ({ ok: true as const, v }), (e) => (e instanceof KernelError || e instanceof AiError ? { ok: false as const, why: e.message } : Promise.reject(e)));

// ── Tiles ──

function Card({ tile, children, id }: { tile: { title: string; size: TileView["size"] }; children?: Child; id?: string }) {
  return (
    <section {...(id ? { id } : {})} aria-label={tile.title} class={cn("flex min-w-0 flex-col gap-2 rounded-[8px] border border-line bg-white p-4", SPAN[tile.size])}>
      <h2 class="m-0 text-[14.5px] font-medium text-muted">{tile.title}</h2>
      {children}
    </section>
  );
}

export type SummaryState = { text: string; writtenAt: string } | null;

// The summary tile: the text as written, when, and Refresh summary (each person's own, from their own numbers).
export function SummaryTile({ tile, dashboardId, summary, problem }: { tile: { title: string; size: TileView["size"] }; dashboardId: string | null; summary: SummaryState; problem?: string | null }) {
  return (
    <Card tile={tile} id="dashboard-summary">
      {summary ? <p class="m-0 text-base leading-relaxed"><Rich text={summary.text} /></p> : null}
      {problem ? <p class="m-0 text-[15px] text-muted">{problem}</p> : null}
      <div class="mt-auto flex items-center gap-3 pt-1">
        {summary ? <span class="flex-1 text-[13.5px] text-muted">Written {summary.writtenAt}</span> : <span class="flex-1" />}
        {dashboardId ? (
          <Button hx-post={`/dashboards/${dashboardId}/summary`} hx-target="#dashboard-summary" hx-swap="outerHTML" hx-disabled-elt="this" class="h-8">
            <Icon name="refresh-cw" size={14} />
            Refresh summary
          </Button>
        ) : null}
      </div>
    </Card>
  );
}

function TileCard({ tile, dashboardId, summary }: { tile: TileView; dashboardId: string | null; summary: SummaryState }) {
  if (tile.state === "summary") return <SummaryTile tile={tile} dashboardId={dashboardId} summary={summary} />;
  if (tile.state === "hidden")
    return (
      <Card tile={tile}>
        <p class="m-0 text-[15px] text-muted">{tile.why}</p>
      </Card>
    );
  return (
    <Card tile={tile}>
      {tile.kpi ? (
        <div class="flex flex-col gap-1">
          <span class="text-[28px] leading-tight font-semibold tabular-nums">{tile.kpi.value}</span>
          {tile.kpi.compare ? (
            <span class="text-[14px] text-muted">
              {tile.kpi.compare.label}: {tile.kpi.compare.value}
              {tile.kpi.compare.change ? ` · ${tile.kpi.compare.change}` : ""}
            </span>
          ) : null}
        </div>
      ) : null}
      {tile.chart ? (tile.chart.labels.length ? <ReportChart chart={tile.chart} compact /> : <p class="m-0 text-[15px] text-muted">No rows yet.</p>) : null}
      {tile.table ? <ReportTable table={tile.table} /> : null}
    </Card>
  );
}

export function TileGrid({ tiles, dashboardId, summary }: { tiles: TileView[]; dashboardId: string | null; summary: SummaryState }) {
  return (
    // The numbers first, in a row of their own, then the charts, tables and summary in the dashboard's order.
    <div class="flex flex-col gap-4">
      {[tiles.filter((t) => t.kind === "kpi"), tiles.filter((t) => t.kind !== "kpi")].map((group) =>
        group.length ? (
          <div class="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
            {group.map((t) => (
              <TileCard tile={t} dashboardId={dashboardId} summary={summary} />
            ))}
          </div>
        ) : null,
      )}
    </div>
  );
}

// ── The prompt box and the preview ──

function PromptBox({ post, placeholder, label }: { post: string; placeholder: string; label: string }) {
  return (
    <form hx-post={post} hx-target="#dashboard-preview" hx-disabled-elt="find button" hx-indicator="#dashboard-working" class="flex flex-col gap-2">
      <textarea name="prompt" required rows={3} aria-label={label} placeholder={placeholder} class="min-h-[88px] w-full resize-y rounded-[6px] border border-line bg-white px-3 py-2 text-base outline-none focus:border-primary focus:shadow-[0_0_0_3px_#DCEEFF]"></textarea>
      <div class="flex items-center gap-3">
        <button type="submit" class={PRIMARY}>
          <Icon name="sparkles" size={15} />
          {label}
        </button>
        <span id="dashboard-working" class="htmx-indicator text-[14px] text-muted">
          Working on it.
        </span>
      </div>
    </form>
  );
}

// The proposal, its numbers worked out for the admin now, and Save. shared: who sees it, as it is now.
async function Preview({ c, d, draftId, save }: { c: Ctx; d: Deps; draftId: string; save: string }) {
  const w = who(c, d);
  const draft = await d.sql.begin((tx) => getDraft(tx, w, draftId));
  const was = draft.dashboard ? await d.sql.begin((tx) => getDashboard(tx, w, draft.dashboard!)) : null;
  const { tiles } = await tilesFor(d.sql, w, draft.spec);
  // A new dashboard starts with its maker only, until they share it.
  const shared = was ? was.shared : false;
  return (
    <div class="flex flex-col gap-4">
      <form hx-post={save} class="flex flex-wrap items-center gap-3 border-b border-line pb-4">
        <input type="hidden" name="draft" value={draft.id} />
        <div class="min-w-0 flex-1">
          <div class="text-lg font-semibold">{draft.title}</div>
          <div class="text-[14px] text-muted">Preview. {NOT_SAVED}</div>
        </div>
        <label class="flex items-center gap-2 text-[15px] text-muted">
          Who sees it
          <select name="seen" class={cn(inputClass, "w-auto")}>
            <option value="everyone" selected={shared}>
              Everyone
            </option>
            <option value="me" selected={!shared}>
              Only its maker
            </option>
          </select>
        </label>
        <button type="submit" class={PRIMARY}>
          Save
        </button>
      </form>
      <TileGrid tiles={tiles} dashboardId={null} summary={null} />
    </div>
  );
}

// ── Pages ──

function Empty({ admin }: { admin: boolean }) {
  return (
    <div class="flex h-full flex-col items-center justify-center gap-2 pb-16">
      <span class="inline-flex size-12 items-center justify-center rounded-[10px] border border-line bg-white text-ink">
        <Icon name="gauge" size={20} />
      </span>
      <div class="pt-2 text-lg font-semibold">No dashboards yet</div>
      {admin ? (
        <a href="/dashboards/new" class={cn(PRIMARY, "mt-2.5")}>
          New dashboard
        </a>
      ) : null}
    </div>
  );
}

async function dashboardPage(c: Ctx, d: Deps, id: string, render: (x: { dash: Dashboard; tiles: TileView[]; summary: SummaryState; formats: Awaited<ReturnType<typeof companyFormats>> }) => Child, path?: string) {
  const w = who(c, d);
  const got = await plainly(d.sql.begin((tx) => getDashboard(tx, w, id)));
  if (!got.ok) return c.notFound();
  const dash = got.v;
  const formats = await companyFormats(d.sql, w.company);
  const { tiles } = await tilesFor(d.sql, w, dash.spec);
  const kept = await d.sql.begin((tx) => summaryOf(tx, w, dash));
  const summary = kept ? { text: kept.text, writtenAt: when(kept.writtenAt, company(c).timeZone, false, formats) } : null;
  const shell = await shellFor(c, d, path);
  return c.html(
    <Shell shell={shell} title={dash.title}>
      {render({ dash, tiles, summary, formats })}
    </Shell>,
  );
}

const Body = ({ children }: { children?: Child }) => <div class="flex min-h-0 flex-1 flex-col gap-5 overflow-auto p-5">{children}</div>;

async function preview(c: Ctx, d: Deps, of: string | null, save: string) {
  const form = await c.req.parseBody();
  const made = await plainly(designDashboard(d.sql, who(c, d), String(form.prompt ?? ""), of));
  if (!made.ok) return c.html(<ErrorText class="!text-left">{made.why}</ErrorText>);
  return c.html(await Preview({ c, d, draftId: made.v, save }));
}

async function save(c: Ctx, d: Deps) {
  const form = await c.req.parseBody();
  const w = who(c, d);
  // Checked again against the apps the admin can see now.
  const visible = await asPerson(d.sql, w.company, w.person, w.now!, visibleFiles);
  const saved = await plainly(d.sql.begin((tx) => saveDashboard(tx, w, String(form.draft ?? ""), form.seen !== "me", visible)));
  if (!saved.ok) return c.html(<ErrorText class="!text-left">{saved.why}</ErrorText>);
  return c.body(null, 204, { "HX-Redirect": `/dashboards/${saved.v}` });
}

const ofParam = (c: Ctx) => c.req.param("id") ?? "";

// "Deleted · Undo", for 8 seconds after a delete. Undo is a change of its own, with its own Audit entry.
function DeletedBar({ id }: { id: string }) {
  return (
    <div role="status" x-data="{ on: true }" x-show="on" {...{ "x-init": "setTimeout(() => on = false, 8000)" }} class="fixed bottom-6 left-1/2 z-30 flex h-10 -translate-x-1/2 items-center gap-4 rounded-[8px] bg-ink pr-2 pl-4 text-[14.5px] text-white shadow-[0_12px_32px_rgba(15,23,43,.24)]">
      Dashboard deleted
      <button type="button" class="h-7 cursor-pointer rounded-[6px] px-2.5 font-medium text-primary-border hover:bg-white/10" hx-post={`/dashboards/${id}/restore`}>
        Undo
      </button>
    </div>
  );
}

// Earlier versions, each with Go back to this version (it becomes the next version; nothing is lost).
async function Versions({ c, d, id, current }: { c: Ctx; d: Deps; id: string; current: number }) {
  const list = await d.sql.begin((tx) => versionsOf(tx, who(c, d), id));
  const formats = await companyFormats(d.sql, company(c).address);
  const earlier = list.filter((v) => v.version !== current);
  if (!earlier.length) return null;
  return (
    <details class="rounded-[8px] border border-line bg-white">
      <summary class="cursor-pointer px-4 py-2.5 text-[15px] text-muted">Earlier versions · {earlier.length}</summary>
      <ul class="m-0 list-none border-t border-line p-0">
        {earlier.map((v) => (
          <li class="flex items-center gap-3 border-b border-line px-4 py-2 text-[15px] last:border-b-0">
            <span class="font-medium">Version {v.version}</span>
            <span class="text-muted">
              {v.title} · {v.tiles} tiles · {v.savedBy}, {when(v.savedAt, company(c).timeZone, false, formats)}
            </span>
            <span class="flex-1" />
            <Button hx-post={`/dashboards/${id}/change/back`} hx-vals={JSON.stringify({ version: v.version })} hx-target="#dashboard-said">
              Go back to this version
            </Button>
          </li>
        ))}
      </ul>
    </details>
  );
}

export const dashboardsRoutes: RouteDef[] = [
  {
    method: "get",
    path: "/dashboards",
    access: "person",
    handle: async (c, d) => {
      const shell = await shellFor(c, d);
      const list = await d.sql.begin((tx) => listDashboards(tx, who(c, d)));
      const formats = await companyFormats(d.sql, company(c).address);
      const admin = person(c).admin;
      const deleted = admin ? c.req.query("deleted") : undefined;
      return c.html(
        <Shell shell={shell} title="Dashboards">
          {deleted ? <DeletedBar id={deleted} /> : null}
          <TopBar title="Dashboards" icon={ICON}>
            {admin && list.length ? (
              <a href="/dashboards/new" class={PRIMARY}>
                <Icon name="plus" size={15} />
                New dashboard
              </a>
            ) : null}
          </TopBar>
          <div class="min-h-0 flex-1 overflow-auto pb-5">
            {list.length ? (
              <Grid label="Dashboards">
                <thead>
                  <tr>
                    <th class={CHECK} />
                    <Head icon="gauge">Dashboard</Head>
                    <Head icon="users">Who sees it</Head>
                    <Head icon="user">Made by</Head>
                    <Head icon="clock">Changed</Head>
                  </tr>
                </thead>
                <tbody>
                  {list.map((x) => (
                    <tr class={ROW}>
                      <td class={CHECK} />
                      <td class="font-medium">
                        <a href={`/dashboards/${x.id}`} class="hover:text-primary-text">
                          {x.title}
                        </a>
                      </td>
                      <td>{x.shared ? "Everyone" : "Only its maker"}</td>
                      <td>{x.makerName}</td>
                      <td class="text-muted">{when(x.updatedAt, company(c).timeZone, false, formats)}</td>
                    </tr>
                  ))}
                </tbody>
              </Grid>
            ) : (
              <Empty admin={admin} />
            )}
          </div>
        </Shell>,
      );
    },
  },
  {
    // A new dashboard from words; ?draft= opens a proposal made elsewhere (an admin's own AI, make_dashboard).
    method: "get",
    path: "/dashboards/new",
    access: "admin",
    handle: async (c, d) => {
      const shell = await shellFor(c, d);
      const draft = c.req.query("draft");
      const shown = draft ? await plainly(Preview({ c, d, draftId: draft, save: "/dashboards/new/save" })) : null;
      return c.html(
        <Shell shell={shell} title="New dashboard">
          <TopBar title="New dashboard" icon={ICON} parent={{ label: "Dashboards", href: "/dashboards" }} />
          <Body>
            <PromptBox post="/dashboards/new/preview" label="Propose a dashboard" placeholder="A sales dashboard: open deals by stage, won this month, a line of deals won by month, the five biggest open deals, and a summary." />
            <div id="dashboard-preview">{shown ? (shown.ok ? shown.v : <ErrorText class="!text-left">{shown.why}</ErrorText>) : null}</div>
          </Body>
        </Shell>,
      );
    },
  },
  { method: "post", path: "/dashboards/new/preview", access: "admin", partOf: "/dashboards/new", handle: (c, d) => preview(c, d, null, "/dashboards/new/save") },
  { method: "post", path: "/dashboards/new/save", access: "admin", partOf: "/dashboards/new", handle: save },
  {
    method: "get",
    path: "/dashboards/:id",
    access: "person",
    handle: (c, d) =>
      dashboardPage(c, d, ofParam(c), ({ dash, tiles, summary }) => (
        <>
          <TopBar title={dash.title} icon={ICON} parent={{ label: "Dashboards", href: "/dashboards" }}>
            {person(c).admin ? (
              <a href={`/dashboards/${dash.id}/change`} class="inline-flex h-9 items-center gap-1.5 rounded-[6px] border border-line bg-white px-3 text-[15px] font-medium hover:bg-fill">
                <Icon name="sparkles" size={15} />
                Change
              </a>
            ) : null}
          </TopBar>
          <Body>
            <TileGrid tiles={tiles} dashboardId={dash.id} summary={summary} />
          </Body>
        </>
      )),
  },
  {
    // Refresh summary: the AI once, from this person's own numbers. When it can't, the tiles stay as they are.
    method: "post",
    path: "/dashboards/:id/summary",
    access: "person",
    partOf: "/dashboards/:id",
    handle: async (c, d) => {
      const w = who(c, d);
      const got = await plainly(d.sql.begin((tx) => getDashboard(tx, w, ofParam(c))));
      if (!got.ok) return c.notFound();
      const tile = got.v.spec.tiles.find((t) => t.kind === "summary") ?? { title: "Summary", size: "medium" as const };
      const problem = await refreshSummary(d.sql, w, got.v.id).then(
        () => null,
        (e) => (e instanceof NoModel ? SUMMARY_WAITS : e instanceof AiError || e instanceof KernelError ? e.message : Promise.reject(e)),
      );
      const formats = await companyFormats(d.sql, w.company);
      const kept = await d.sql.begin((tx) => summaryOf(tx, w, got.v));
      const summary = kept ? { text: kept.text, writtenAt: when(kept.writtenAt, company(c).timeZone, false, formats) } : null;
      return c.html(<SummaryTile tile={tile} dashboardId={got.v.id} summary={summary} problem={problem} />);
    },
  },
  {
    // Change a dashboard from words, rename it or delete it. The dashboard as it is shows until a preview replaces it.
    method: "get",
    path: "/dashboards/:id/change",
    access: "admin",
    handle: async (c, d) => {
      // ?draft=: a proposal made elsewhere (make_dashboard), in place of the dashboard as it is.
      const draft = c.req.query("draft");
      const shown = draft ? await plainly(Preview({ c, d, draftId: draft, save: `/dashboards/${ofParam(c)}/change/save` })) : null;
      return dashboardPage(
        c,
        d,
        ofParam(c),
        ({ dash, tiles, summary }) => (
          <>
            <TopBar title={dash.title} icon={ICON} parent={{ label: "Dashboards", href: "/dashboards" }}>
              <a href={`/dashboards/${dash.id}`} class="inline-flex h-9 items-center rounded-[6px] border border-line bg-white px-3 text-[15px] font-medium hover:bg-fill">
                Done
              </a>
            </TopBar>
            <Body>
              <div class="flex flex-wrap items-end gap-3">
                <form hx-post={`/dashboards/${dash.id}/change/rename`} hx-target="#dashboard-said" class="flex items-end gap-2">
                  <label class="flex flex-col gap-1.5 text-[15px] text-muted">
                    Name
                    <input name="title" value={dash.title} maxlength={60} class={cn(inputClass, "w-72")} />
                  </label>
                  <Button type="submit">Rename</Button>
                </form>
                <span class="flex-1" />
                <Button hx-post={`/dashboards/${dash.id}/change/delete`} hx-confirm={`Delete “${dash.title}”?`} hx-target="#dashboard-said">
                  <Icon name="trash-2" size={15} />
                  Delete
                </Button>
              </div>
              <div id="dashboard-said" />
              <Versions c={c} d={d} id={dash.id} current={dash.version} />
              <PromptBox post={`/dashboards/${dash.id}/change/preview`} label="Propose a change" placeholder="Add a tile of deals lost this month, and drop the summary." />
              <div id="dashboard-preview">
                {shown ? shown.ok ? shown.v : <ErrorText class="!text-left">{shown.why}</ErrorText> : <TileGrid tiles={tiles} dashboardId={null} summary={summary} />}
              </div>
            </Body>
          </>
        ),
        `/dashboards/${ofParam(c)}`,
      );
    },
  },
  { method: "post", path: "/dashboards/:id/change/preview", access: "admin", partOf: "/dashboards/:id/change", handle: (c, d) => preview(c, d, ofParam(c), `/dashboards/${ofParam(c)}/change/save`) },
  { method: "post", path: "/dashboards/:id/change/save", access: "admin", partOf: "/dashboards/:id/change", handle: save },
  {
    method: "post",
    path: "/dashboards/:id/change/rename",
    access: "admin",
    partOf: "/dashboards/:id/change",
    handle: async (c, d) => {
      const form = await c.req.parseBody();
      const done = await plainly(d.sql.begin((tx) => renameDashboard(tx, who(c, d), ofParam(c), String(form.title ?? ""))));
      if (!done.ok) return c.html(<ErrorText class="!text-left">{done.why}</ErrorText>);
      return c.body(null, 204, { "HX-Redirect": `/dashboards/${ofParam(c)}/change` });
    },
  },
  {
    method: "post",
    path: "/dashboards/:id/change/delete",
    access: "admin",
    partOf: "/dashboards/:id/change",
    handle: async (c, d) => {
      const done = await plainly(d.sql.begin((tx) => deleteDashboard(tx, who(c, d), ofParam(c))));
      if (!done.ok) return c.html(<ErrorText class="!text-left">{done.why}</ErrorText>);
      return c.body(null, 204, { "HX-Redirect": `/dashboards?deleted=${ofParam(c)}` });
    },
  },
  {
    method: "post",
    path: "/dashboards/:id/change/back",
    access: "admin",
    partOf: "/dashboards/:id/change",
    handle: async (c, d) => {
      const form = await c.req.parseBody();
      const w = who(c, d);
      const visible = await asPerson(d.sql, w.company, w.person, w.now!, visibleFiles);
      const done = await plainly(d.sql.begin((tx) => goBackTo(tx, w, ofParam(c), Number(form.version), visible)));
      if (!done.ok) return c.html(<ErrorText class="!text-left">{done.why}</ErrorText>);
      return c.body(null, 204, { "HX-Redirect": `/dashboards/${ofParam(c)}/change` });
    },
  },
  {
    // Undo a delete.
    method: "post",
    path: "/dashboards/:id/restore",
    access: "admin",
    partOf: "/dashboards/:id/change",
    handle: async (c, d) => {
      const done = await plainly(d.sql.begin((tx) => restoreDashboard(tx, who(c, d), ofParam(c))));
      if (!done.ok) return c.html(<ErrorText class="!text-left">{done.why}</ErrorText>);
      return c.body(null, 204, { "HX-Redirect": `/dashboards/${ofParam(c)}` });
    },
  },
];

