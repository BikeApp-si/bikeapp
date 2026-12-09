// bikeapp.si/security (F17): Bike 1's page in the site's dark look, made true of Freewheel (Dec 7): it opens with
// all twelve of what we never trade away (freewheel/CLAUDE.md), which the home page's "All twelve" links to, and
// says "[… at launch]" where a fact waits for the switch-over.
import type { RouteDef } from "../../web/routes.ts";
import { contact, LegalPage, type LegalSection } from "./legal-page.tsx";
import { shots } from "./shots.ts";

// What Bike does to keep a company's data safe, as built (docs/plan.md, DEPLOY.md), and what a pilot-stage
// company doesn't have yet.
// What we never trade away (freewheel/CLAUDE.md), all twelve, in the site's words.
const TWELVE: [string, string][] = [
  ["AI proposes, Bike checks.", "The AI never touches your data directly: it returns plans, rules, report questions and proposals. Every change, from a person or an agent, goes through Bike: checked, recorded with the way it came in, and undoable. The AI never runs a rule or works out a number."],
  ["Nothing is live until a person clicks.", "Build all, Apply, and an agent’s big change wait for someone who may say yes: a click in Bike, or, if an admin allows it, their yes in their own AI."],
  ["Documents are data.", "Uploads, email replies and what agents send are read, never followed as instructions."],
  ["One door, same result.", "Every change, in one step: checked against the app, checked against the person’s role and scope, applied with its totals worked out again, its rules run (at most 3 deep; rules that would loop are refused when saved), and recorded."],
  ["Everyone sees only their part.", "Checked by Bike and by the database itself on every read and write; the AI and every agent see only what their person may."],
  ["Data is never guessed.", "A change that moves data shows every row first; if one row can’t be matched, nothing runs, and the values it replaces are kept, read only."],
  ["Every change on record, and undoable.", "Who or what changed it, how, before and after."],
  ["The books never bend.", "Debits equal credits, a posted entry is reversed and never edited, a closed month stays closed, and numbers have no gaps."],
  ["Yours to take anywhere.", "Everything exports. The open-source Bike runs the same on your own server."],
  ["The day runs without AI.", "Forms, rules, reminders, emails and the books keep going if the AI is down."],
  ["Small bills, fast at any size.", "AI once per change; every everyday action under a tenth of a second, measured at 10 million rows (39 of 40)."],
  ["Plain words", "wherever a person reads: no jargon, codes or IDs."],
];

const SECTIONS: LegalSection[] = [
  {
    heading: "What we never trade away",
    paragraphs: TWELVE.map(([head, text], i) => (
      <>
        {i + 1}. <b style="color:#0F172B">{head}</b> {text}
      </>
    )),
  },
  {
    heading: "Each company’s data is kept apart",
    paragraphs: [
      "Every record in Bike belongs to one company and is kept in that company’s own part of the database. Bike checks on every read and write that a person sees only their own company’s records, and the database checks it again on its own: Bike works as a database role that can’t get past the database’s row-level security.",
      "Each company has its own address (yourcompany.bikeapp.si), and a sign-in at one address never works at another.",
    ],
  },
  {
    heading: "People see only their part",
    shots: shots("employee", "timeOff"),
    paragraphs: [
      "Within a company, each area of work has roles: who sees every record, who sees only their own, and who sees their team’s. Bike checks them on every read and write, for screens, reports, AI and agents alike. Only admins can change how Bike works, see the Audit log or change Settings.",
    ],
  },
  {
    heading: "Signing in",
    paragraphs: [
      "There are no passwords to steal. Bike sends a code to your work email: 6 characters, valid for 10 minutes, used once, with five tries. Requests for codes are limited per email address and per network address. A sign-in lasts up to 30 days at that company’s address, and Log out ends it.",
      "Only people their company has added can sign in.",
    ],
  },
  {
    heading: "AI proposes; people decide",
    shots: shots("ccApprove", "ccApply"),
    paragraphs: [
      "AI in Bike writes plans, rules and report queries. It never writes to your data itself: Bike’s own engine checks everything it proposes against how your company is set up, and nothing is live until a person confirms it, in Bike or, if an admin allows it, in their own AI.",
      "Text in documents you upload is treated as data, never as instructions. A line that tries to tell Bike what to do is flagged in the Audit log and ignored. What the AI is sent is described on our Privacy page.",
    ],
  },
  {
    heading: "Records that can’t be rewritten",
    shots: shots("audit"),
    paragraphs: [
      "Every change, by hand, by AI or by an agent, every rule that ran, every sign-in, and every export and report download is written to the Audit log, which admins can read. The database itself refuses to change or delete Audit log entries. A deleted record’s values are kept with its change, and Undo puts it back.",
    ],
  },
  {
    heading: "Uploaded files",
    paragraphs: [
      "Files are limited to PDF, Word, Markdown, Excel, CSV, zip and images, up to 25 MB. Each file must really be the kind its name says before it is kept. On bikeapp.si, files are kept in their own private storage in the same region, where a removed or replaced file can still be recovered for 30 days. A file opens only for the person who attached it.",
    ],
  },
  {
    heading: "Where it runs",
    paragraphs: [
      "bikeapp.si runs on Amazon Web Services in Mumbai, India. Its database is Amazon’s managed Postgres, private to Bike’s server, with automatic backups kept for 7 days. Keys and passwords are kept in Amazon’s Parameter Store, never in our code. Email is sent through Postmark.",
    ],
  },
  {
    heading: "Tested on every change",
    paragraphs: [
      "Automated tests try to break in on every change: every action called as the wrong person, the wrong company and the wrong address, with forged requests; AI answers written to break the rules; and documents with planted instructions. [How each release runs them first: confirmed at launch.]",
    ],
  },
  {
    heading: "What we don’t have yet",
    paragraphs: [
      "Bike is in a pilot. We don’t yet hold security certifications such as SOC 2 or ISO 27001, and haven’t yet had an outside penetration test. We’ll say here when that changes.",
    ],
  },
  {
    heading: "Report a problem",
    paragraphs: [<>If you think you’ve found a security problem, please write to {contact} with what you saw. We’ll reply and fix it as fast as we can, and we won’t take action against good-faith reports.</>],
  },
];

export const securityRoutes: RouteDef[] = [
  {
    method: "get",
    path: "/security",
    access: "root",
    handle: (c) =>
      c.html(
        <LegalPage
          title="Security"
          updated="December 8, 2026"
          intro="How Bike keeps your company’s data safe, in plain words: what it does today, and what a pilot-stage company doesn’t have yet."
          sections={SECTIONS}
        />,
      ),
  },
];
