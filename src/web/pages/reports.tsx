// Reports (m33-d), admins only, from Bike 1's app/ws/[ws]/(app)/reports: the reports this admin saved, the one run
// most recently first, the apps each reads, how often it's emailed and its last run; a row opens its chat with the
// report in the panel. Nobody else's are listed. Also the report's own parts, wherever it shows: the panel (11d, 12c),
// Save and the schedule (m33-a, m33-b), Run again (12d), and the CSV and PDF (11h, 11i). The kernel checks each is
// the admin's own report.
import type postgres from "postgres";
import { ReportPanel, viewsOf } from "../../chat/report-view.tsx";
import { startRunAgain } from "../../chat/report.ts";
import { KernelError } from "../../kernel/company.ts";
import { listSaved, savedState, saveForLater, setSchedule, unsave, type ReportEvery } from "../../kernel/report/saved.ts";
import { getReport, recordDownload, type Who } from "../../kernel/report/store.ts";
import { companyFormats } from "../../kernel/settings.ts";
import { toCsv } from "../../lib/csv.ts";
import { reportPdf } from "../../mail/report-pdf.ts";
import { schemaFor } from "../../tables/apply.ts";
import { q } from "../../tables/ddl.ts";
import { Icon, SystemIcon } from "../icons.tsx";
import { Shell, TopBar } from "../kit.tsx";
import { company, person, type Ctx, type Deps, type RouteDef } from "../routes.ts";
import { CHECK, Grid, Head, ROW } from "../table/grid.tsx";
import { shellFor } from "./frame.tsx";

const who = (c: Ctx, d: Deps): Who => ({ company: company(c).address, person: person(c).id, now: d.now() });

// A run with its view and whether its rows have changed since; null when it isn't this admin's.
async function viewOf(sql: postgres.Sql, c: Ctx, w: Who, id: string) {
  const co = company(c);
  const formats = await companyFormats(sql, co.address);
  return sql
    .begin(async (tx) => {
      const r = await getReport(tx, w, id);
      const runs = r.firstId ? [await getReport(tx, w, r.firstId), r] : [r];
      const { reports, changed } = await viewsOf(tx, w, runs, co.timeZone, formats);
      return { run: r, view: reports[r.id]!, changed: changed[r.id] ?? false };
    })
    .catch((e) => (e instanceof KernelError ? null : Promise.reject(e)));
}

async function panel(c: Ctx, d: Deps, problem?: string | null) {
  const w = who(c, d);
  const got = await viewOf(d.sql, c, w, c.req.param("id") ?? "");
  if (!got) return c.notFound();
  const saved = await savedState(d.sql, w, got.run.id);
  return c.html(<ReportPanel report={got.view} changed={got.changed} saved={saved} problem={problem ?? null} />);
}

// A change to Save or the schedule, then the panel again; a refusal is said under the schedule.
async function thenPanel(c: Ctx, d: Deps, change: () => Promise<void>) {
  const problem = await change().then(
    () => null,
    (e) => (e instanceof KernelError ? e.message : Promise.reject(e)),
  );
  return panel(c, d, problem);
}

// The schedule as the panel's pickers send it.
function everyOf(form: Record<string, unknown>): ReportEvery | null | Record<string, unknown> {
  const unit = String(form.unit ?? "off");
  if (unit === "off") return null;
  if (unit === "week") return { unit, weekday: Number(form.weekday ?? 1) || 1 };
  if (unit === "month") return { unit, day: Number(form.day ?? 1) || 1 };
  return { unit };
}

// "Spend by team, Q4.csv", with a plain-letters name for browsers that want one.
const download = (name: string, type: string) => {
  const plain = name.replace(/[^\x20-\x7e]/g, "-").replace(/"/g, "");
  return { "Content-Type": type, "Content-Disposition": `attachment; filename="${plain}"; filename*=UTF-8''${encodeURIComponent(name)}` };
};

export function NoReports() {
  return (
    <div class="flex h-full flex-col items-center justify-center gap-2 pb-16">
      <span class="inline-flex size-12 items-center justify-center rounded-[10px] border border-line bg-white text-ink">
        <Icon name="chart-column" size={20} />
      </span>
      <div class="pt-2 text-lg font-semibold">No reports yet</div>
      <div class="max-w-md text-center text-base text-muted">Ask a question about your data on Home, then click Save on its report to keep it here.</div>
      <a href="/home" class="mt-2.5 inline-flex h-9 items-center gap-1.5 rounded-[6px] border border-line bg-white px-3.5 text-[15px] font-medium shadow-[0_1px_2px_rgba(0,0,0,.05)] hover:bg-page">
        <Icon name="message-square" size={14} />
        Ask on Home
      </a>
    </div>
  );
}

export const reportsRoutes: RouteDef[] = [
  {
    method: "get",
    path: "/reports",
    access: "admin",
    handle: async (c, d) => {
      const shell = await shellFor(c, d);
      const saved = await listSaved(d.sql, who(c, d));
      return c.html(
        <Shell shell={shell} title="Reports">
          <TopBar title="Reports" icon={<SystemIcon page="reports" />} />
          <div class="min-h-0 flex-1 overflow-auto pb-5">
            {saved.length ? (
              <Grid label="Reports">
                <thead>
                  <tr>
                    <th class={CHECK} />
                    <Head icon="chart-column">Report</Head>
                    <Head icon="layout-grid">Apps</Head>
                    <Head icon="mail">Emailed</Head>
                    <Head icon="clock">Last run</Head>
                  </tr>
                </thead>
                <tbody>
                  {saved.map((s) => (
                    <tr class={ROW}>
                      <td class={CHECK} />
                      <td class="font-medium !whitespace-normal">
                        <a href={s.chatId ? `/home?chat=${s.chatId}&report=${s.reportId}` : `/reports/${s.reportId}/pdf`} class="hover:text-primary-text">
                          {s.title}
                        </a>
                      </td>
                      <td class="!whitespace-normal text-icon">{s.apps}</td>
                      <td class="!whitespace-normal">{s.emailed}</td>
                      <td class="text-muted">{s.lastRun}</td>
                    </tr>
                  ))}
                </tbody>
              </Grid>
            ) : (
              <NoReports />
            )}
          </div>
        </Shell>,
      );
    },
  },
  // The panel, wherever the report is opened from (its reply's Open, a Reports row, the email's link).
  { method: "get", path: "/reports/:id/panel", access: "admin", partOf: "/reports", handle: (c, d) => panel(c, d) },
  { method: "post", path: "/reports/:id/save", access: "admin", partOf: "/reports", handle: (c, d) => thenPanel(c, d, () => saveForLater(d.sql, who(c, d), c.req.param("id") ?? "")) },
  { method: "post", path: "/reports/:id/unsave", access: "admin", partOf: "/reports", handle: (c, d) => thenPanel(c, d, () => unsave(d.sql, who(c, d), c.req.param("id") ?? "")) },
  {
    method: "post",
    path: "/reports/:id/schedule",
    access: "admin",
    partOf: "/reports",
    handle: async (c, d) => {
      const form = await c.req.parseBody();
      return thenPanel(c, d, () => setSchedule(d.sql, who(c, d), c.req.param("id") ?? "", everyOf(form)));
    },
  },
  {
    // 12d: Bike's new reply in the report's chat runs it again; the chat opens to show it.
    method: "post",
    path: "/reports/:id/again",
    access: "admin",
    partOf: "/reports",
    handle: async (c, d) => {
      const out = await d.sql.begin((tx) => startRunAgain(tx, who(c, d), c.req.param("id") ?? "")).catch((e) => (e instanceof KernelError ? null : Promise.reject(e)));
      if (!out) return c.notFound();
      return c.body(null, 204, { "HX-Redirect": `/home?chat=${out.chatId}` });
    },
  },
  {
    // 11i: plain numbers, with the total. Each download is an event.
    method: "get",
    path: "/reports/:id/csv",
    access: "admin",
    handle: async (c, d) => {
      const w = who(c, d);
      const got = await viewOf(d.sql, c, w, c.req.param("id") ?? "");
      if (!got) return c.notFound();
      await d.sql.begin((tx) => recordDownload(tx, w, got.run, "csv"));
      const v = got.view;
      return c.body(toCsv([v.csv.columns, ...v.csv.rows.map((row) => row.map((x) => String(x)))]), 200, download(`${v.title}.csv`, "text/csv; charset=utf-8"));
    },
  },
  {
    // 11h: the PDF, with who made it and the company's address at its foot.
    method: "get",
    path: "/reports/:id/pdf",
    access: "admin",
    handle: async (c, d) => {
      const w = who(c, d);
      const co = company(c);
      const got = await viewOf(d.sql, c, w, c.req.param("id") ?? "");
      if (!got) return c.notFound();
      await d.sql.begin((tx) => recordDownload(tx, w, got.run, "pdf"));
      const [by] = await d.sql.unsafe<{ name: string }[]>(`select name from ${q(schemaFor(co.address))}.people where id = $1`, [got.run.ranAs]);
      const bytes = reportPdf(got.view, { by: by?.name ?? "", company: co.name, address: `${co.address}.${d.rootHost}` });
      return c.body(bytes as Uint8Array<ArrayBuffer>, 200, download(`${got.view.title}.pdf`, "application/pdf"));
    },
  },
];
