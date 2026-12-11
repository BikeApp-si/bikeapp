// How each email in the outbox reads, from Bike 1's tick: the company's name and logo, the person's first name, and
// the template for its kind. An email Bike sends to one person carries a signed reply address when replies are set
// up (REPLY_SIGNING_KEY), so an answer in their own words comes back to the kernel (kernel/replies.ts).
import type postgres from "postgres";
import type { Mail } from "../jobs/tick.ts";
import type { DigestMail } from "../kernel/digest.ts";
import type { MorningItem } from "../kernel/morning.ts";
import { REPLYABLE, replyAddress, type ReplyMail } from "../kernel/replies.ts";
import type { ReportMail } from "../kernel/report/scheduled.ts";
import { getReport } from "../kernel/report/store.ts";
import { reportView } from "../kernel/report/view.ts";
import { loadSetup } from "../kernel/setup.ts";
import { companyFormats, companyLogo } from "../kernel/settings.ts";
import type { Weekly } from "../kernel/weekly.ts";
import { dayIn } from "../lib/format.ts";
import { schemaFor } from "../tables/apply.ts";
import { q } from "../tables/ddl.ts";
import { rootHost } from "../web/host.ts";
import { reportPdf } from "./report-pdf.ts";
import type { Email } from "./send.ts";
import { digestEmail } from "./templates/digest.ts";
import { markUrl } from "./templates/frame.ts";
import { morningEmail } from "./templates/morning.ts";
import { notifyEmail, notifyManyEmail, readyEmail, type NotifyManyPayload, type NotifyPayload, type ReadyPayload } from "./templates/notify.ts";
import { replyEmail } from "./templates/reply.ts";
import { reportEmail, reportRefusedEmail } from "./templates/report.ts";
import { weeklyEmail } from "./templates/weekly.ts";

export async function renderMail(sql: postgres.Sql, m: Mail, env: Record<string, string | undefined> = process.env): Promise<Email> {
  const s = q(schemaFor(m.company));
  const [co] = await sql.unsafe<{ name: string; time_zone: string }[]>(`select name, time_zone from ${s}.company`);
  const logo = await companyLogo(sql, m.company);
  const mark = markUrl({ address: m.company, logoAt: logo?.updatedAt ?? null });
  const base = { to: m.to, address: m.company, mark };
  const firstName = m.name.split(" ")[0] ?? m.name;
  const company = co?.name ?? m.company;
  const replyTo = REPLYABLE.has(m.kind) ? replyAddress(m.company, m.seq, env) : undefined;
  const replies = !!replyTo;

  const email: Email = await (async () => {
    switch (m.kind) {
      case "morning":
        return morningEmail({ ...base, firstName, company, replies, ...(m.payload as { date: string; items: MorningItem[] }) });
      case "digest":
        return digestEmail({ ...base, firstName, mail: m.payload as DigestMail, formats: await companyFormats(sql, m.company) });
      case "weekly":
        return weeklyEmail({ ...base, firstName, company, replies, week: m.payload as Weekly });
      case "notify":
        return notifyEmail({ ...base, payload: m.payload as NotifyPayload });
      case "notify_many":
        return notifyManyEmail({ ...base, payload: m.payload as NotifyManyPayload });
      case "ready":
        return readyEmail({ ...base, payload: m.payload as ReadyPayload });
      case "reply":
        return replyEmail({ ...base, firstName, mail: m.payload as ReplyMail });
      case "report":
        return reportMail(sql, m, base, company, co?.time_zone ?? "UTC");
      default:
        throw new Error(`No email reads as ${m.kind}`);
    }
  })();
  return replyTo ? { ...email, replyTo } : email;
}

// A scheduled report's email (m33-e), built as its author: the run's table, and its PDF.
async function reportMail(sql: postgres.Sql, m: Mail, base: { to: string; address: string; mark: string }, company: string, timeZone: string): Promise<Email> {
  const p = m.payload as ReportMail;
  const person = await sql.unsafe<{ id: string; name: string }[]>(`select p.id, p.name from ${q(schemaFor(m.company))}.people p where lower(p.email) = lower($1)`, [m.to]);
  const author = person[0];
  const chatOf = async (reportId: string) =>
    (await sql.unsafe<{ chat: string | null }[]>(`select chat from ${q(schemaFor(m.company))}.reports where id = $1`, [reportId]))[0]?.chat ?? "";
  if (p.kind === "refused") return reportRefusedEmail({ ...base, title: p.title, chatId: await chatOf(p.reportId), reason: p.reason, every: p.every });
  if (!author) throw new Error("The report's author isn't in People");
  const formats = await companyFormats(sql, m.company);
  const made = await sql.begin(async (tx) => {
    const r = await getReport(tx, { company: m.company, person: author.id }, p.reportId);
    const setup = await loadSetup(tx, m.company, dayIn(r.ranAt, timeZone));
    const sheets = setup.apps.flatMap((a) => a.file.sheets);
    const words = (sheet: string) => {
      const row = sheets.find((x) => x.name === sheet)?.row;
      return { one: row?.one ?? "row", many: row?.many ?? "rows" };
    };
    const view = reportView(r, words, timeZone, undefined, formats);
    const weekday = new Intl.DateTimeFormat("en-US", { weekday: "short", timeZone: "UTC" }).format(new Date(`${dayIn(r.ranAt, timeZone)}T00:00:00Z`));
    return { view, chatId: r.chatId ?? "", asOf: `${weekday}, ${view.ranAt}` };
  });
  const pdf = reportPdf(made.view, { by: author.name, company, address: `${m.company}.${rootHost()}` });
  const read = made.view.card.split(" · ").at(-1) ?? "";
  return reportEmail({ ...base, view: made.view, asOf: made.asOf, read, every: p.every, pdf, chatId: made.chatId });
}
