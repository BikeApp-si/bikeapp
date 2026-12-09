// The pages about Bike itself, drawn as topics (topic.tsx): open source, compare and about.
import type { Topic } from "./topic.ts";

export const REPO = "https://github.com/BikeApp-si/bikeapp";
export const VERSION = "2.0.0";

export const OPEN_SOURCE: Topic = {
  path: "/open-source",
  nav: "Open source",
  summary: "Run Bike on your own server, free under Apache-2.0",
  eyebrow: `Bike ${VERSION} · Apache-2.0`,
  title: "Run Bike",
  second: "on your own server",
  lead: "The Bike a company runs itself is open source: one company at one address, on a machine you control, with your data never leaving it. Free under Apache-2.0, with your own AI key or none at all.",
  sections: [
    {
      label: "What you get",
      title: "All of Bike,",
      second: "on your machine",
      points: [
        "The same core that runs bikeapp.si: apps, Customize, rules and replays, reports, the books, the Audit log, MCP",
        "One company at one address, with no sign-up page and no website",
        "Postgres 17 with row security, a virus scanner for uploads, and a database backup every day",
        "HTTPS from Caddy beside Bike, or behind your own proxy",
        "Email through your own mail relay, or none: admins then find sign-in codes in Bike’s log",
      ],
    },
    {
      label: "Install",
      title: "Four steps,",
      second: "a few commands",
      steps: [
        ["Get Bike", `Clone the repository at its release tag, v${VERSION}, and open its install folder.`],
        ["Fill in .env", "Bike’s address, three long random values, and, if you have them, your mail relay and your Anthropic key."],
        ["Start it", "One Docker Compose command builds Bike and starts it with its database, scanner and backups."],
        ["First run", "One command on the server makes your company and its first admin, who signs in and sets the company up from Home."],
      ],
      paras: ["You need a Linux server (x86-64 or ARM) with 2 vCPUs, 4 GB of memory and 20 GB of disk, Docker with Compose, and an address pointing at it."],
    },
    {
      label: "AI, your way",
      title: "Your own key,",
      second: "or no AI at all",
      cards: [
        ["Your own Anthropic key", "Everything works: building and changing apps from words, reports from questions, filters in plain words. Add it in .env or in Settings › AI."],
        ["No AI", "Everything else works: forms, tables, rules, reminders, emails, the books. Apps come from an app set or are changed by hand."],
      ],
    },
    {
      label: "Updates and backups",
      title: "Yours to run,",
      second: "and to roll back",
      paras: [
        "Updating is checking out the next release tag and running the same command. Bike only ever adds tables and columns, so going back to the version before leaves your data readable.",
        "The database is dumped to a backups folder when Bike starts and then once a day, keeping 14 days. Restoring is three commands.",
      ],
    },
    {
      label: "Support",
      title: "Help when you want it,",
      second: "no standing access",
      paras: ["Paid support is priced with each company: help installing, help with every update, and email answers within one working day. We never hold access to your server; you send logs when you ask for help."],
    },
  ],
  related: [REPO, "/docs/install", "/pricing", "/contact"],
  docs: "install",
};

export const COMPARE: Topic = {
  path: "/compare",
  nav: "Compare",
  summary: "Bike beside spreadsheets and a traditional ERP",
  eyebrow: "Compare",
  title: "Bike beside spreadsheets",
  second: "and a traditional ERP",
  lead: "Most growing companies run on spreadsheets until they hurt, then on an ERP someone else designed. Here is where Bike sits between the two, fairly.",
  sections: [
    {
      label: "Spreadsheets",
      title: "Everything a spreadsheet does well,",
      second: "without what goes wrong",
      cards: [
        ["Who sees what", "A shared sheet shows everyone everything, or nothing. In Bike each person sees their own rows, their team’s, or all, checked on every read."],
        ["One version", "No copies by email, no “final_v3”. One table, with every change on record and undoable."],
        ["Steps and approvals", "A spreadsheet can’t make a purchase wait for its approver. Bike’s steps can’t be skipped while their condition holds."],
        ["Work that happens by itself", "Reminders before a date, a rent row every month, the next app started when a row is approved."],
        ["Numbers you can trust", "Totals worked out by Bike on every change, never a formula someone overwrote."],
        ["Still easy", "Bike brings in your spreadsheets as they are, and anyone can edit straight in the table."],
      ],
    },
    {
      label: "A traditional ERP",
      title: "An ERP’s discipline,",
      second: "without its project",
      cards: [
        ["Built from how you work", "Bike plans your apps from your own documents, in an afternoon, instead of fitting you to a standard design over months."],
        ["Changed in words", "An admin describes a change and applies it after reading it, instead of paying for a consultant’s change request."],
        ["Priced per person", "Any number of people, a small price each, and AI credits included."],
        ["The same rules", "Steps, roles, an Audit log and books whose rules never bend: what makes an ERP trustworthy is kept."],
      ],
    },
    {
      label: "Fairly",
      title: "Where Bike isn’t",
      second: "the right fit yet",
      points: [
        "Payroll, stock and its valuation, and manufacturing aren’t in Bike yet",
        "Tax outside India, the USA and a tax you set yourself comes country by country",
        "There are no mobile apps and no connections to other software yet",
        "Bike hasn’t yet been tested with large companies",
      ],
      paras: ["The roadmap says what comes next."],
    },
  ],
  related: ["/why-bike", "/roadmap", "/pricing", "/features"],
};

export const ABOUT: Topic = {
  path: "/about",
  nav: "About",
  summary: "Why we build Bike, and how",
  eyebrow: "About",
  title: "Software that fits",
  second: "how your company works",
  lead: "Every company runs on software someone else designed for some other company. People bend their work to fit it, pay consultants to change it, and keep the rest in spreadsheets. Bike is built to end that.",
  sections: [
    {
      label: "The mission",
      title: "The all-in-one ERP",
      second: "for any kind of business",
      paras: [
        "Built from how the company already works, changed by saying what should change, and run by everyone with point and click. Every number computed, never guessed. Every change on record. The AI proposes; the company decides.",
      ],
    },
    {
      label: "What we never trade away",
      title: "AI proposes,",
      second: "Bike checks",
      cards: [
        ["Nothing live until a person clicks", "Build all, Apply, and an agent’s big change wait for someone who may say yes: a click in Bike, or, if an admin allows it, their yes in their own AI."],
        ["Documents are data", "Uploads, email replies and what agents send are read, never followed as instructions."],
        ["One door, same result", "Every change goes through one kernel: checked, applied, rules run, recorded."],
        ["Everyone sees only their part", "Checked by Bike and by the database, for people, the AI and agents alike."],
        ["The day runs without AI", "Forms, rules, reminders, emails and the books keep going if the AI is down."],
        ["Yours to take anywhere", "Everything exports, and the open-source Bike runs the same on your own server."],
      ],
    },
    {
      label: "How we build",
      title: "In the open,",
      second: "tested on every change",
      paras: [
        "Bike 2 was rebuilt from zero in December 2026 so that people and AI agents work through the same kernel. Its core is open source under Apache-2.0, and more than 1,500 automated tests run on every change, including ones that try to break in as the wrong person or with planted instructions.",
        "Bike is made by a small team and is in a pilot. We read every message sent to us.",
      ],
    },
  ],
  related: ["/security", "/open-source", "/roadmap", "/contact"],
};
