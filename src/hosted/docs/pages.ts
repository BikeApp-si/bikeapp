import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { BIKE_GUIDE } from "../../ai/guide/bike-guide.ts";
import { markdownBlocks } from "./markdown.ts";
import { LIMITS } from "../../appfile/validate.ts";
import { bullet, paragraph, readGuide, section } from "./guide-parts.ts";
import { MORE_PAGES } from "./more-pages.ts";

// bikeapp.si/docs (E1): how all of Bike works, page by page, written by a fixed template from the Bike guide, so it
// says only what Bike does and changes when the guide does. No AI. The same pages for everyone: a page for admins says
// so in its group. Approved as mocked (tmp/screens/e1-a-docs, Nov 8).

export type Block =
  | { kind: "p"; text: string }
  | { kind: "h2"; text: string }
  | { kind: "list"; items: string[]; ordered?: boolean; start?: number }
  | { kind: "code"; text: string } // a command to copy (the self-host pages, O5b)
  | { kind: "callout"; text: string } // the pale blue box with an info icon
  | { kind: "quote"; text: string }; // something a person types, with a grey bar

export type DocPage = { slug: string; group: string; title: string; lead: string; blocks: Block[] };

export const GROUPS = ["Getting started", "Working in Bike", "Building and changing apps", "Agents and AI", "Accounts", "Run Bike yourself", "Reference"] as const;

// Run Bike yourself (O5b; F20): the open Bike's install guide, a copy of freewheel/install/README.md (a test keeps the two
// the same), as three pages (installing, backups, updating), and a page on AI, email and settings on your own server.
type Read = (file: string) => string;
const readContent: Read = (file) => readFileSync(fileURLToPath(new URL(`./content/${file}`, import.meta.url)), "utf8");

export function selfHostPages(read: Read = readContent): DocPage[] {
  const guide = read("own-server.md");
  const at = (h: string) => {
    const i = guide.indexOf(`\n## ${h}\n`);
    if (i < 0) throw new Error(`The install guide has no section “${h}”`);
    return i;
  };
  const backups = at("Backups");
  const updating = at("Updating");
  const parts: [string, string, string][] = [
    ["install", "Install", guide.slice(0, backups)],
    ["back-up-and-restore", "Back up and restore", `# Back up and restore\n${guide.slice(backups + "\n## Backups\n".length, updating)}`],
    ["update", "Update", `# Update\n${guide.slice(updating + "\n## Updating\n".length)}`],
    ["own-server-settings", "AI, email and settings", read("own-server-settings.md")],
  ];
  return parts.map(([slug, title, md]) => {
    const { lead, blocks } = markdownBlocks(md, {});
    // A lead is drawn as plain words: a command in it reads without its marks.
    return { group: "Run Bike yourself", title, slug, lead: lead.replace(/`/g, ""), blocks };
  });
}

const p = (text: string): Block => ({ kind: "p", text });
const h2 = (text: string): Block => ({ kind: "h2", text });
const ul = (items: string[]): Block => ({ kind: "list", items });
const callout = (text: string): Block => ({ kind: "callout", text });
const quote = (text: string): Block => ({ kind: "quote", text });
// A guide line as paragraphs, a sentence or two each, so a long line reads as a page.
const paras = (text: string): Block[] => text.split(/(?<=\.) (?=[A-Z])/).reduce<string[]>((out, s, i) => (i % 2 ? [...out.slice(0, -1), `${out.at(-1)} ${s}`] : [...out, s]), []).map(p);

const ADMINS = "For admins.";

export function docPages(guide = BIKE_GUIDE): DocPage[] {
  const g = readGuide(guide);
  const E = "Elsewhere in Bike";
  const app = (label: string) => bullet(g, "An app", label);
  const [intro] = section(g, "").paragraphs;

  const pages: Omit<DocPage, "slug">[] = [
    // Getting started
    {
      group: "Getting started",
      title: "What Bike is",
      lead: intro!,
      blocks: [
        h2("Who does what"),
        p("Admins build apps and change them. Everyone else works in them by point and click: forms, tables and boards."),
        callout("AI writes plans, rules and report questions. Bike itself checks and runs them, the same way every time, and nothing is live until an admin clicks."),
        h2("What's in an app"),
        p(app("Sheets")),
        p("Each app is written out in plain words: its sheets, its steps, who sees what, and what happens by itself."),
        h2("Where it runs"),
        p("At bikeapp.si, kept up by us, or on your own server with the open-source Bike, free under Apache-2.0."),
      ],
    },
    {
      group: "Getting started",
      title: "Signing in",
      lead: "You sign in with a code sent to your work email. There's no password.",
      blocks: [
        p("Go to your company's address, such as yourcompany.bikeapp.si, and type your work email. Bike emails you a 6-character code; type it in, and you're in."),
        p("A wrong code says how many tries are left."),
      ],
    },
    {
      group: "Getting started",
      title: "Home",
      lead: "Home is where you start each day.",
      blocks: [
        h2("For everyone"),
        p("Your apps, and under Do it yourself the forms your roles let you fill in, most used first."),
        h2("For admins"),
        p("“What should Bike run for you next?”: write what you need, attach your documents, or ask a question about your data. Below it, your recent chats."),
        quote("Track customer contracts, with a reminder 90 days before the notice date."),
      ],
    },

    // Working in Bike
    {
      group: "Working in Bike",
      title: "An app and its sheets",
      lead: "Each part of the work is an app, such as Customer contracts, Hiring or Spend.",
      blocks: (["Sheets", "Questions", "Steps", "Rules", "Roles", "Connections"] as const).flatMap((l) => [h2(l), ...paras(app(l))]),
    },
    { group: "Working in Bike", title: "The Data tab", lead: "Every app opens on its Data tab: the table, and each row's record.", blocks: paras(bullet(g, E, "The Data tab")) },
    { group: "Working in Bike", title: "Views and the board", lead: "See a sheet the way you think about it, and keep it that way.", blocks: paras(bullet(g, E, "Views")) },
    {
      group: "Working in Bike",
      title: "Your Inbox",
      lead: "Everything waiting on you, and what you sent, in one place.",
      blocks: [...paras(bullet(g, E, "Inbox, for everyone"))],
    },
    { group: "Working in Bike", title: "Waiting on me", lead: "What waits on you, counted beside each app.", blocks: [p(bullet(g, E, "Waiting on me"))] },
    { group: "Working in Bike", title: "Search with ⌘K", lead: "Press ⌘K, or click Search at the top of the sidebar.", blocks: [p(bullet(g, E, "⌘K"))] },
    { group: "Working in Bike", title: "People", lead: "Everyone in the company, with who reports to whom.", blocks: [p(bullet(g, E, "People"))] },

    // Building and changing apps
    {
      group: "Building and changing apps",
      title: "Build from your documents",
      lead: "Give Bike the documents you already have, and it plans every app at once.",
      blocks: [
        p(ADMINS),
        p("On Home, attach a write-up of how you work, your policies and an export from your old system. Bike plans each app with its connections, rules and the rows it brings in, and asks one question when your data and your policies disagree."),
        p("Read the plan in plain words. Nothing is built until you click Build all."),
        callout("Uploaded documents are read as data, never as instructions. A line that tries to give Bike orders is flagged in the Audit log, never followed."),
      ],
    },
    {
      group: "Building and changing apps",
      title: "Describe an app in words",
      lead: "Say what you need on Home, and Bike writes the app out for you to read before it's made.",
      blocks: [
        p(ADMINS),
        quote("Track supplier bills, matched to their purchase, and paid only once approved."),
        p("Bike replies with the app in plain words: its sheets, steps, who sees what and what happens by itself. Reply to change it, attach a spreadsheet to bring in its rows, and click Create. What a new app needs from the apps you have is listed under Also changes and applied with it."),
        h2("Building an app well"),
        ul(section(g, "Building an app well").bullets.map((b) => b.line)),
      ],
    },
    {
      group: "Building and changing apps",
      title: "Start from an app set",
      lead: "A ready set of apps for one kind of company.",
      // The guide's "from Home, Or start from an app set" isn't built in Freewheel yet (adding a set is, in the kernel).
      blocks: [p(ADMINS), p("Listed now, both in beta: a K-12 school (CBSE) and a professional services firm. A set uses no AI, and its apps are then changed in Customize like any other."), p("[Adding a set from Home: coming]")],
    },
    {
      group: "Building and changing apps",
      title: "Customize",
      lead: "Change an app by writing what you want in plain words. Bike shows how the app will read before anything changes, and nothing is live until you click Apply.",
      blocks: [
        p("Open an app and click Customize, beside Data. The chat is on the left; on the right is how the app works, as a picture or as plain text. Customize is for admins."),
        quote("Add a Legal review step before Signed, only for contracts over $50,000."),
        h2("What you can change"),
        ul(section(g, "What Customize can change").bullets.map((b) => b.line)),
        callout(paragraph(g, "What Customize can change", "Nothing is live")),
        h2("Questions and advice"),
        p(paragraph(g, "What Customize can change", "Customize also answers")),
      ],
    },
    {
      group: "Building and changing apps",
      title: "What Customize can't change",
      lead: "What Customize can't do in this version, and the nearest thing it can.",
      blocks: [p(ADMINS), ul(section(g, "What Customize can't change in this version, and the nearest").bullets.map((b) => b.line))],
    },
    {
      group: "Building and changing apps",
      title: "Who sees what",
      lead: "Every app says who can see and do what, and Bike checks it on every read and write.",
      blocks: [p(ADMINS), ...paras(app("Roles")), h2("Who sees a new sheet"), ...section(g, "Who sees a new sheet").paragraphs.flatMap(paras)],
    },
    {
      group: "Building and changing apps",
      title: "Reports and Chats",
      lead: "Ask about your data in words, and get a table and a chart.",
      blocks: [h2("Reports"), ...paras(bullet(g, E, "Reports (admins)")), quote("Income against expenses by month this year."), h2("Chats"), p(bullet(g, E, "Chats (admins)"))],
    },
    { group: "Building and changing apps", title: "Ontology and company rules", lead: "How the company runs, in plain words.", blocks: [p(ADMINS), p(bullet(g, E, "Ontology (admins)"))] },
    { group: "Building and changing apps", title: "Audit log", lead: "Every change, on record.", blocks: [p(ADMINS), ...paras(bullet(g, E, "Audit log (admins)"))] },
    { group: "Building and changing apps", title: "Settings", lead: "The company's own details, and how it writes numbers and dates.", blocks: [p(ADMINS), ...paras(bullet(g, E, "Settings (admins)"))] },

    // Reference
    {
      group: "Reference",
      title: "Limits",
      lead: "What one app can hold.",
      blocks: [
        ul([
          `${LIMITS.sheets} sheets in an app.`,
          `${LIMITS.columns} questions on a sheet.`,
          `${LIMITS.steps} steps before the end steps.`,
          `${LIMITS.rules} rules in an app; a rule never runs another more than 3 deep.`,
          `${LIMITS.treeDepth} levels in a sheet whose rows sit under each other.`,
          "5 tabs on a form.",
        ]),
      ],
    },
    { group: "Reference", title: "Not in Bike yet", lead: "What Bike doesn't do yet.", blocks: section(g, "Not in Bike yet").paragraphs.flatMap(paras) },
  ];
  // The pages written by hand, each after the page it names.
  for (const { after, page } of MORE_PAGES) {
    const i = pages.findIndex((x) => x.title === after);
    if (i < 0) throw new Error(`No docs page “${after}” to put “${page.title}” after`);
    pages.splice(i + 1, 0, page);
  }
  const fromGuide = pages.map((x) => ({ ...x, slug: slugOf(x.title) }));
  // Run Bike yourself sits before Reference, as GROUPS orders them.
  const reference = fromGuide.findIndex((x) => x.group === "Reference");
  return [...fromGuide.slice(0, reference), ...selfHostPages(), ...fromGuide.slice(reference)];
}

export const slugOf = (title: string) =>
  title
    .toLowerCase()
    .replace(/⌘k/g, "k")
    .replace(/[’']/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

