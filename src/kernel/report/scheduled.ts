// The scheduled report emails (F7), from Bike 1's server/kernel/report/scheduled.ts, run by the hourly job from 07:00
// in the company's time zone. Each saved report that is owed a send runs its query again as its author, with the
// author's access as of now: no AI, the kernel adds it up. The run is kept with the report, and the email is queued in
// the outbox, so a refused send is tried again (how it reads, with its PDF, comes with F13), and the report's chat gets a short reply saying so. Once per report and date.
// An author who is no longer an admin gets nothing and the schedule stops; a query that can't run any more sends its
// plain reason instead.
import type postgres from "postgres";
import { dayIn } from "../../lib/format.ts";
import { schemaFor } from "../../tables/apply.ts";
import { q } from "../../tables/ddl.ts";
import { addMessage, updateMessage } from "../chats.ts";
import { KernelError } from "../company.ts";
import { logEvent } from "../events.ts";
import { readCall } from "../waiting.ts";
import { runReport } from "./run.ts";
import { everyWords, owedOn, type ReportEvery } from "./saved.ts";
import { appNamed, capabilitiesOf, getReport, saveReport, type Who } from "./store.ts";
import { when } from "./view.ts";

export type ReportMail = { kind: "run"; reportId: string; every: string } | { kind: "refused"; title: string; reportId: string; reason: string; every: string };

const weekday = (day: string) => new Intl.DateTimeFormat("en-US", { weekday: "short", timeZone: "UTC" }).format(new Date(`${day}T00:00:00Z`));

type Owed = { id: string; author: string; first_id: string; every: ReportEvery; every_since: string; email: string; admin: boolean; on: string };

export async function sendScheduledReports(sql: postgres.Sql, company: string, now: Date): Promise<{ sent: number }> {
  const s = q(schemaFor(company));
  const [c] = await sql.unsafe<{ time_zone: string }[]>(`select time_zone from ${s}.company`);
  const timeZone = c?.time_zone ?? "UTC";
  const today = dayIn(now, timeZone);
  const list = await sql.unsafe<Omit<Owed, "on">[]>(
    `select r.id, r.author, r.first_id, r.every, r.every_since::text as every_since, p.email, p.admin from ${s}.saved_reports r join ${s}.people p on p.id = r.author
     where r.unsaved_at is null and r.stopped_why is null and r.every is not null order by r.saved_at, r.id`,
  );
  const owed: Owed[] = list.flatMap((x) => {
    const on = owedOn(x.every, x.every_since, today);
    return on ? [{ ...x, on }] : [];
  });

  let count = 0;
  for (const o of owed) {
    const w: Who = { company, person: o.author, now };
    const every = everyWords(o.every);
    const done = await sql.begin(async (tx) => {
      // Claimed for this date first: a second job finds it taken and sends nothing.
      const claimed = await tx.unsafe(`insert into ${s}.report_sends (saved, on_date, sent_at) values ($1, $2, $3) on conflict do nothing returning 1`, [o.id, o.on, now.toISOString()]);
      if (!claimed.length) return false;
      const [own] = await tx.unsafe<{ title: string; result: never; chat: string | null }[]>(`select title, result, chat from ${s}.reports where id = $1`, [o.first_id]);
      const app = await appNamed(tx, w, own ? capabilitiesOf(own.result)[0] : undefined);
      const details = { report: `“${own?.title ?? ""}”` };
      if (!o.admin) {
        const why = "Its author is no longer an admin.";
        await tx.unsafe(`update ${s}.saved_reports set stopped_why = $2 where id = $1`, [o.id, why]);
        await logEvent(tx, company, { at: now, who: null, app, event: "report.unscheduled", details: { ...details, why }, chat: own?.chat ?? null });
        return false;
      }
      const first = await getReport(tx, w, o.first_id);
      // In a savepoint: a query that fails leaves the rest of the send's transaction usable.
      const result = await tx
        .savepoint(async (sp) => runReport(await readCall(sp, company, o.author, today), first.query, { asOf: now }))
        .catch((e: Error) => {
          if (e instanceof KernelError) return e;
          throw e;
        });
      if (result instanceof Error) {
        await tx.unsafe(`update ${s}.report_sends set refused = $3 where saved = $1 and on_date = $2`, [o.id, o.on, result.message]);
        const mail: ReportMail = { kind: "refused", title: first.title, reportId: first.id, reason: result.message, every };
        await tx.unsafe(`insert into ${s}.outbox (person, kind, payload, created_at) values ($1, 'report', $2, $3)`, [o.author, tx.json(mail as never), now.toISOString()]);
        await logEvent(tx, company, { at: now, who: o.author, app, event: "report.emailed", details: { ...details, to: o.email, problem: result.message }, chat: first.chatId });
        return true;
      }
      const text = `Emailed to you: as of ${weekday(today)}, ${when(now, timeZone)}.`;
      // The chat says so (m33-c): a short reply with the run's card and downloads.
      const messageId = first.chatId ? await addMessage(tx, w, first.chatId, { from: "bike", text }) : null;
      const run = await saveReport(tx, w, { chatId: first.chatId, messageId, firstId: first.id, title: first.title, query: first.query, chart: first.chart, series: first.series, how: first.how, missing: first.missing, sentence: text, result, ranAt: now });
      if (messageId) await updateMessage(tx, w, messageId, { parts: [{ kind: "report", reportId: run.id, brief: true }] });
      await tx.unsafe(`update ${s}.report_sends set report = $3 where saved = $1 and on_date = $2`, [o.id, o.on, run.id]);
      const mail: ReportMail = { kind: "run", reportId: run.id, every };
      await tx.unsafe(`insert into ${s}.outbox (person, kind, payload, created_at) values ($1, 'report', $2, $3)`, [o.author, tx.json(mail as never), now.toISOString()]);
      await logEvent(tx, company, { at: now, who: o.author, app, event: "report.emailed", details: { ...details, to: o.email }, chat: first.chatId });
      return true;
    });
    if (done) count++;
  }
  return { sent: count };
}
