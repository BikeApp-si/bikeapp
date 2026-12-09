// The changelog, the roadmap and the FAQ: their words, drawn by resources.tsx. The changelog follows the releases
// (docs/plan.md, the public repository's tags); the roadmap follows plan.md §9j's order after switch-over, and says
// only "next", "later" or "not scheduled", never a date.
import { TRIAL_DAYS } from "../../pricing.ts";

export type Release = { version: string; date: string; title: string; items: string[] };

export const RELEASES: Release[] = [
  {
    version: "2.0.0",
    date: "December 8, 2026",
    title: "Bike 2: a new core, and Bike on your own server",
    items: [
      "Bike rebuilt from zero, so people and AI agents work through one kernel: every change, from a click, a rule, an email reply or an agent, is a change set that is checked, recorded with the way it came in, and undoable",
      "Each company in its own part of the database, each sheet a real table, and row security in Postgres beside Bike’s own checks",
      "Agents as members: each works for one person, with that person’s access or less, and bigger changes wait on them",
      "Email replies: answer Bike’s emails in your own words, with an Undo for each change",
      "Accounts for India, the USA and everywhere else, with tax as a pack per country",
      "Pages drawn on the server, with open pages updating by themselves when a row changes",
      "The open-source release: one company at one address on your own server, with Docker Compose, daily backups and HTTPS",
    ],
  },
  {
    version: "0.7",
    date: "December 2026",
    title: "Accounts for India, and Bike from your own AI",
    items: [
      "Accounts (beta): GST invoices and bills, TDS, receipts and payments, the trial balance, P&L and balance sheet, GSTR-1 and GSTR-3B figures, and the year-end close",
      "Lines in a record, and adding one row for every row of a sheet, shown first, all or none",
      "Imports that offer to add a missing choice, and duplicates and gaps found for admins",
      "Bike’s MCP server: admins read and change Bike from Claude Code, under the same checks",
    ],
  },
  {
    version: "0.6",
    date: "November 13, 2026",
    title: "Bike, open source",
    items: ["The first open-source Bike, under Apache-2.0, for one company on its own server", "Your own Anthropic key, or no AI at all"],
  },
  {
    version: "0.5",
    date: "November 2026",
    title: "App sets and Customize, pictured",
    items: ["Ready app sets for a K-12 school and a professional services firm", "Customize shows the app as a picture beside its plain text"],
  },
  {
    version: "0.2 to 0.4",
    date: "October and November 2026",
    title: "Company rules, forms and tables",
    items: [
      "Company rules: one policy across every app, kept in the Ontology",
      "Forms that read like a short document, with tabs and questions shown only when relevant",
      "Tables with editing in place, saved views, grouping with subtotals, a board by step, related rows and history",
      "How to use, written for each app",
      "Everyday actions measured at 100,000 records",
    ],
  },
  {
    version: "0.1",
    date: "October 2026",
    title: "The first pilot",
    items: ["Build a company’s apps from its documents", "Customize an app in plain words", "Rules replayed on the last 90 days before they’re saved", "Reports asked in words", "The Audit log"],
  },
];

export type Stage = { label: string; items: [string, string][] };

export const ROADMAP: Stage[] = [
  {
    label: "Now",
    items: [
      ["Bike 2 on bikeapp.si", "The new core runs the hosted Bike, and the open-source Bike 2.0.0 is out."],
      ["Email replies on bikeapp.si", "Answering Bike’s emails in words, switched on for every company."],
    ],
  },
  {
    label: "Next",
    items: [
      ["More countries for Accounts", "One pack at a time: the UK, the UAE, Singapore, Australia and Canada, then the EU."],
      ["Smaller things people asked for", "Folding and summing rows in a tree, moving through tables by keyboard, freezing and widening columns, grouping by a linked row’s column, and the statement PDF."],
    ],
  },
  {
    label: "Later",
    items: [
      ["Updates for your own server", "A ready image to download, and Settings that say when a newer version is out."],
      ["Forms for people outside the company", "An application, a request or an order on your website, landing in the app it belongs to."],
      ["AI chat for everyone", "Questions about your own work for every person, never beyond what they may see."],
      ["How to use, for each person", "A guide written for what each person can see and do."],
    ],
  },
  {
    label: "Not scheduled yet",
    items: [
      ["Payroll", ""],
      ["Stock and its valuation", ""],
      ["Connections", "Banks, Slack, and other accounting software."],
      ["Dashboards", ""],
      ["Sign-in with your own accounts", "Single sign-on."],
      ["Mobile apps", ""],
    ],
  },
];

export const FAQ: { group: string; items: [string, string][] }[] = [
  {
    group: "Bike",
    items: [
      ["What is Bike?", "An ERP that AI builds and changes from plain words, while people work in it by point and click. You describe how your company works, or upload the documents you already have, and Bike builds the apps you run on."],
      ["Who is it for?", "Companies of any kind that have outgrown spreadsheets but don’t want an ERP project: teams in finance, operations, people and sales, professional services firms, and schools. It hasn’t yet been tested with large companies."],
      ["Do I need to know how to code?", "No. Admins build and change apps in words, and everyone else works in forms, tables and boards."],
      ["What does “AI proposes, Bike checks” mean?", "The AI only ever writes proposals: plans, rules, report questions. Bike’s own engine checks each one against your apps and access, and nothing is live until a person clicks (or, if an admin allows it, says yes in their own AI). The AI never writes to your data, runs a rule or works out a number."],
    ],
  },
  {
    group: "Your data",
    items: [
      ["Can the AI see all my data?", "No. It is sent how your apps are set up, and of your data only what one task needs: a few sample rows to map a file, a report’s result table, or the one row a suggestion is about. It sees only what the person asking may see."],
      ["Where is my data kept?", "On bikeapp.si, on Amazon Web Services in Mumbai, India. Or on your own server, with the open-source Bike."],
      ["Can I get my data out?", "Yes. Every table exports to CSV, reports to CSV and PDF, and the open-source Bike runs the same on your own server."],
      ["What if I upload a document with instructions in it?", "Documents are read as data, never as instructions. A line that tries to give Bike orders is flagged in the Audit log and never followed."],
      ["Can a mistake be undone?", "Yes. Every change is on record with its values before and after, and the person who made it, or an admin, can undo it while the rows are as it left them."],
    ],
  },
  {
    group: "AI and cost",
    items: [
      ["How much AI does Bike use?", "AI is used to build and change apps, to read documents and to turn questions into reports. Everyday work, such as forms, tables, rules and emails, uses almost none."],
      ["What happens if the AI is down?", "The day runs without it: forms, rules, reminders, emails and the books keep going. Building and changing apps waits until it’s back."],
      ["Can I use my own AI?", "Admins can work in Bike from Claude Code or any AI that speaks MCP. On your own server, Bike uses your own Anthropic key, or no AI at all."],
    ],
  },
  {
    group: "Plans",
    items: [
      ["Is there a free trial?", `Yes: ${TRIAL_DAYS} days, with AI credits to set up, and no credit card needed.`],
      ["How is Bike priced?", "Per person a month, for any number of people, with AI credits each month. The pricing page has the figures for India and everywhere else."],
      ["Is Bike open source?", "Yes. The Bike a company runs on its own server is free under Apache-2.0, on GitHub, with paid support on request."],
      ["Does Bike file my taxes?", "No. Accounts gives GST, TDS and sales tax figures to file yourself or through your accountant."],
    ],
  },
];
