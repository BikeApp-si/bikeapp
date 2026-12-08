import { describe, expect, it } from "vitest";
import type { ReportView } from "../kernel/report/view.ts";
import { US } from "../lib/format.ts";
import { pdfText } from "../lib/pdf.ts";
import { reportPdf } from "./report-pdf.ts";

// 11h's page: the title line with the period, the sources, who made it and when (with the year), the table with its
// total, and how it was worked out. Freewheel prints the PDF itself, so the test reads its text back.

const VIEW: ReportView = {
  id: "r1",
  title: "Spend by team, Q4",
  ranAt: "Oct 26, 10:02",
  ranOn: "Oct 26, 2026, 10:02",
  firstId: null,
  sources: "Spend and Tools and budgets",
  period: "Oct 1–26, 2026",
  card: "Report · Spend, Tools and budgets · 128 purchases",
  how: ["Budget: each team’s Q4 budget in Tools and budgets."],
  chart: { kind: "none", labels: [], formats: US, series: [] },
  table: { columns: ["Team", "Budget"], rows: [["Engineering", "$60,000"]], numeric: [false, true] },
  print: { columns: ["Team", "Budget"], rows: [["Engineering", "$60,000"], ["Sales", "$30,000"]], total: ["Total", "$90,000"], numeric: [false, true] },
  csv: { columns: ["Team", "Budget"], rows: [["Engineering", 60000]] },
};

describe("the report PDF's page", () => {
  it("says what, from where, by whom and when, with the total", () => {
    const bytes = reportPdf(VIEW, { by: "Wade Wilson", company: "Fernwood Labs", address: "fernwood.bikeapp.si" });
    expect(Buffer.from(bytes.slice(0, 8)).toString()).toBe("%PDF-1.4");
    const text = pdfText(bytes);
    expect(text).toContain("Oct 1–26, 2026 · from Spend and Tools and budgets · made by Wade Wilson on Oct 26, 2026, 10:02");
    expect(text.join("|")).toContain("Total|$90,000");
    expect(text).toContain("Budget: each team’s Q4 budget in Tools and budgets.");
    expect(text).toContain("Fernwood Labs · fernwood.bikeapp.si");
  });

  it("runs onto more pages when the table is long, each with its header and page number", () => {
    const rows = Array.from({ length: 80 }, (_, i) => [`Team ${i + 1}`, "$1"]);
    const text = pdfText(reportPdf({ ...VIEW, print: { ...VIEW.print, rows } }, { by: "Wade Wilson", company: "Fernwood Labs", address: "fernwood.bikeapp.si" }));
    const pages = Number(text.find((t) => t.startsWith("Page 1 of "))?.slice("Page 1 of ".length));
    expect(pages).toBeGreaterThan(1);
    expect(text).toContain(`Page ${pages} of ${pages}`);
    expect(text.filter((t) => t === "Team")).toHaveLength(pages);
    expect(text).toContain("Team 80");
  });
});
