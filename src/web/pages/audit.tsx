// The Audit log (9a, F12): every change in the company, exactly as recorded, for admins only. Search, the app and
// person filters, Download CSV, and Undo on each change set that hasn't been undone (the kernel's own undo, which
// refuses when a row has changed since).
import { auditCsv, auditLog, auditPeople, type AuditEntry, type AuditFilter } from "../../kernel/audit.ts";
import { KernelError } from "../../kernel/company.ts";
import { asPerson } from "../../kernel/reads.ts";
import { undo } from "../../kernel/write.ts";
import { dayIn, formatUtc } from "../../lib/format.ts";
import { Icon, SystemIcon } from "../icons.tsx";
import { cn, Shell, TopBar } from "../kit.tsx";
import { company, person, type Ctx, type Deps, type RouteDef } from "../routes.ts";
import { CHECK, Grid, Head, QUIET, ROW, TOOLBAR, UNDER_TOOLBAR } from "../table/grid.tsx";
import { shellFor } from "./frame.tsx";

const PAGE = 100;

const filterOf = (c: Ctx): AuditFilter => ({ search: c.req.query("q") || undefined, app: c.req.query("app") || undefined, who: c.req.query("who") || undefined } as AuditFilter);
const asAdmin = <T,>(c: Ctx, d: Deps, fn: Parameters<typeof asPerson<T>>[4]) => asPerson(d.sql, company(c).address, person(c).id, d.now(), fn);
const queryOf = (f: AuditFilter) => new URLSearchParams(Object.entries(f).filter(([, v]) => v) as [string, string][]).toString();

const SELECT = cn(QUIET, "appearance-none bg-transparent pr-2 outline-none");

function Entries({ entries }: { entries: AuditEntry[] }) {
  return (
    <Grid label="Audit log">
      <thead>
        <tr>
          <th class={CHECK} />
          {/* Each header with its icon, as T1's tables have them. */}
          <Head icon="clock">Time (UTC)</Head>
          <Head icon="user">Who</Head>
          <Head icon="layout-grid">App</Head>
          <Head icon="zap">Event</Head>
          <Head icon="align-left">Details</Head>
          <th />
        </tr>
      </thead>
      <tbody>
        {entries.map((e) => (
          <tr class={ROW}>
            <td class={CHECK} />
            <td class="text-muted tabular-nums">{formatUtc(e.at)}</td>
            <td>{e.who}</td>
            <td class="text-nav">{e.app ?? "—"}</td>
            <td class="font-mono text-[13.5px] text-nav">{e.event}</td>
            <td class="max-w-[520px] truncate" title={e.text}>
              {e.text}
              {e.chat ? (
                <a href={`/home?chat=${e.chat}`} class="ml-2 text-primary-text hover:underline">
                  View chat
                </a>
              ) : null}
            </td>
            <td class="text-right">
              {e.changeSet && !e.undone ? (
                <button type="button" class={QUIET} hx-post={`/audit/undo?set=${e.changeSet}`} hx-swap="none">
                  Undo
                </button>
              ) : e.undone ? (
                <span class="px-2 text-[14.5px] text-muted">Undone</span>
              ) : null}
            </td>
          </tr>
        ))}
      </tbody>
    </Grid>
  );
}

function AuditPage({ f, page, apps, people }: { f: AuditFilter; page: Awaited<ReturnType<typeof auditLog>>; apps: { id: string; name: string }[]; people: string[] }) {
  const qs = queryOf(f);
  return (
    <div id="audit-page" class="flex min-h-0 flex-1 flex-col">
      <TopBar title="Audit log" icon={<SystemIcon page="audit" />}>
        <a href={`/audit.csv${qs ? `?${qs}` : ""}`} class={QUIET} download>
          <Icon name="download" size={16} />
          Download CSV
        </a>
      </TopBar>
      <div class="min-h-0 flex-1 overflow-auto" style={UNDER_TOOLBAR}>
        <form class={TOOLBAR} hx-get="/audit" hx-trigger="input changed delay:250ms from:input, change from:select, submit" hx-target="#audit-page" hx-select="#audit-page" hx-swap="outerHTML" hx-push-url="true">
          <label class="inline-flex h-7 w-64 shrink-0 items-center gap-3 rounded-[6px] px-2 text-[14.5px] text-muted hover:bg-active-nav focus-within:text-ink focus-within:ring-1 focus-within:ring-line">
            <Icon name="search" size={16} />
            <input type="search" name="q" value={f.search ?? ""} aria-label="Search the log" placeholder="Search the log…" autocomplete="off" class="min-w-0 flex-1 bg-transparent outline-none placeholder:text-muted" />
          </label>
          <select name="app" aria-label="App" class={SELECT}>
            <option value="">All apps</option>
            {apps.map((a) => (
              <option value={a.id} selected={a.id === f.app}>
                {a.name}
              </option>
            ))}
          </select>
          <select name="who" aria-label="Person" class={SELECT}>
            <option value="">All people</option>
            {people.map((p) => (
              <option value={p} selected={p === f.who}>
                {p}
              </option>
            ))}
          </select>
          <span class="ml-auto text-[14.5px] text-muted">
            {page.matching.toLocaleString("en-US")} of {page.total.toLocaleString("en-US")} events · admins only
          </span>
        </form>
        <Entries entries={page.entries} />
      </div>
    </div>
  );
}

export const auditRoutes: RouteDef[] = [
  {
    method: "get",
    path: "/audit",
    access: "admin",
    handle: async (c, d) => {
      const f = filterOf(c);
      const shell = await shellFor(c, d);
      const [page, people, apps] = await asAdmin(c, d, async (call) => [
        await auditLog(call, { ...f, limit: PAGE }),
        await auditPeople(call),
        call.setup.apps.map((a) => ({ id: a.id, name: a.file.name })),
      ] as const);
      return c.html(
        <Shell shell={shell} title="Audit log">
          <AuditPage f={f} page={page} apps={apps} people={people} />
        </Shell>,
      );
    },
  },
  {
    method: "get",
    path: "/audit.csv",
    access: "admin",
    partOf: "/audit",
    handle: async (c, d) => {
      const csv = await asAdmin(c, d, (call) => auditCsv(call, filterOf(c)));
      return c.body(csv, 200, { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="audit-log-${dayIn(d.now(), company(c).timeZone)}.csv"` });
    },
  },
  {
    method: "post",
    path: "/audit/undo",
    access: "admin",
    partOf: "/audit",
    handle: async (c, d) => {
      const now = d.now();
      try {
        await undo(d.sql, { company: company(c).address, person: person(c).id, way: "screen", today: dayIn(now, company(c).timeZone), now }, c.req.query("set") ?? "");
      } catch (e) {
        if (e instanceof KernelError) return c.text(e.errors.join(" "), 400);
        throw e;
      }
      const from = c.req.header("hx-current-url");
      const back = from ? new URL(from).search : "";
      return (c.header("HX-Redirect", `/audit${back}`), c.body(null, 200));
    },
  },
];
