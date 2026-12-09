// Numbers the site shows, each as it was measured (plan §9j, Performance: shown only as measured results). Change one
// only with a new measurement, and say how it was taken here.
export const MEASURED = {
  // Dec 8: everything a sheet page loads (app.css, htmx, Alpine and Bike's own scripts), gzipped: 48.8 KB. Other pages
  // load less.
  pageCode: "49 KB",
  // Dec 8: the AI calls (ai_calls) of building a sales CRM from a write-up and four CSV exports from an old CRM,
  // through Claude Code: 1 design and 3 rule-writing calls, $0.145; the 45 rows came in through Bike, with no AI.
  build: { apps: "1", rows: "45", calls: "4", cost: "$0.15", perApp: "$0.15" },
  // Dec 8, the same build: the AI's time to plan the app as ai_calls logged it, the design call (33.6 s) and writing its
  // rules (6.7 s), 40.3 s. Create itself runs on Bike's engine, with no AI. The home page's first numbers use it.
  planSeconds: "40 seconds",
} as const;
