// Reports and Chats (Bike 1's reports.spec on its seeded Fernwood, and saved-reports.spec on fernwood-33): Fernwood
// with its report history (test/report-history.ts) and Wade's three report chats, each asked on its day with its first
// run kept as of then, as Bike 1's seed/history/chats.ts writes them: with the screens' words for what the AI would
// have said, so seeding never calls the AI. Reopened today, Spend by team says its rows have changed since (12c).
// Bike 1 ran the report flows on fernwood itself; here they get copies of their own (fernwood-12 for 12a–12f).
import type postgres from "postgres";
import { addMessage, startChat, touchChat, updateMessage } from "../../src/kernel/chats.ts";
import { asPerson } from "../../src/kernel/reads.ts";
import { runReport } from "../../src/kernel/report/run.ts";
import type { ReportQuery } from "../../src/kernel/report/schema.ts";
import { capabilitiesOf, saveReport, type Chart, type Series } from "../../src/kernel/report/store.ts";
import { BY_TEAM, CLOUD_REPORT, ID, seedReportHistory, STARTERS, STEP11 } from "../../test/report-history.ts";
import { setupFinished, type Seed } from "../seed.ts";

type SeededReport = { at: Date; question: string; title: string; query: ReportQuery; chart: Chart; series: Series; how: string[]; missing: string | null; sentence: string };

const REPORT_CHATS: SeededReport[] = [
  {
    at: new Date("2026-10-20T16:15:00Z"), // Oct 20, 11:15
    question: STEP11.cloud,
    title: "Cloud spend since July",
    query: CLOUD_REPORT,
    chart: "bar",
    series: [{ column: "Cloud", role: "measure" }],
    how: ["Cloud: expenses in Spend in the Cloud category, added up by month. 16 expenses."],
    missing: "Spend only has expenses from Jul 1, 2026, when it was created, so 2025 can't be answered.",
    sentence: "Spend only has expenses from Jul 1, 2026, when it was created, so I can’t answer for 2025. From Jul 1 to today, cloud cost **$18,400**.",
  },
  {
    at: new Date("2026-10-26T14:48:00Z"), // Oct 26, 09:48
    question: STEP11.starters,
    title: "November starters",
    query: STARTERS,
    chart: "none",
    series: [],
    how: ["From Hiring (offers accepted), Onboarding (tasks) and Spend (laptop purchases), joined by person. 3 people."],
    missing: null,
    sentence: "3 people start in November. **Leo Grant** has no onboarding tasks and no laptop request yet.",
  },
  {
    at: new Date("2026-10-26T15:02:00Z"), // Oct 26, 10:02 (REPORT_ASKED)
    question: STEP11.byTeam,
    title: "Spend by team, Q4",
    query: BY_TEAM,
    chart: "bar",
    series: [{ column: "Budget", role: "comparison" }, { column: "Spent", role: "measure" }],
    how: [
      "Spent: purchases in Spend at Approved, Ordered or Received, dated Oct 1–26, 2026, added up by team. 128 purchases; 6 rejected ones are left out.",
      "Budget: each team’s Q4 budget in Tools and budgets.",
      "Left: budget minus spent.",
    ],
    missing: null,
    sentence: "This quarter so far (Oct 1–26), teams have spent **$95,300 of $140,000**. Marketing has used 87% of its budget and Engineering 82%, with two months to go.",
  },
];

const KEYS: Record<string, string> = { Spend: "spend", "Tools and budgets": "tools", Onboarding: "onboarding", Hiring: "hiring", "Customer contracts": "contracts" };

export const withReportChats: Seed = async (sql: postgres.Sql, company: string) => {
  await seedReportHistory(sql, company, { hiring: true });
  await setupFinished(sql, company);
  for (const r of REPORT_CHATS) {
    const w = { company, person: ID.wade, now: r.at };
    const result = await asPerson(sql, company, ID.wade, r.at, (call) => runReport(call, r.query, { asOf: r.at }));
    await sql.begin(async (tx) => {
      const { chatId } = await startChat(tx, w, "report", { text: r.question });
      const replyId = await addMessage(tx, w, chatId, { from: "bike", text: r.sentence });
      const saved = await saveReport(tx, w, { chatId, messageId: replyId, title: r.title, query: r.query, chart: r.chart, series: r.series, how: r.how, missing: r.missing, sentence: r.sentence, result, ranAt: r.at });
      await updateMessage(tx, w, replyId, { parts: [{ kind: "report", reportId: saved.id }] });
      // In the report's own order (12a: "Hiring, Onboarding, Spend").
      await touchChat(tx, w, chatId, { title: r.title, apps: capabilitiesOf(result).map((n) => KEYS[n] ?? n) });
    });
  }
};

export default {
  "fernwood-12": withReportChats,
  "fernwood-33": withReportChats,
} satisfies Record<string, Seed>;
