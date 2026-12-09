// The docs pages written by hand (F20 site): what the Bike guide doesn't say page by page yet, written from what Bike
// does as built (setup, emails and replies, rules, imports, tidy, add one for every row, undo, MCP and agents, the AI,
// Accounts). Each names the page it follows, so pages.ts puts it in place; a page with no place is an error.
import type { Block, DocPage } from "./pages.ts";

const p = (text: string): Block => ({ kind: "p", text });
const h2 = (text: string): Block => ({ kind: "h2", text });
const ul = (items: string[]): Block => ({ kind: "list", items });
const ol = (items: string[]): Block => ({ kind: "list", items, ordered: true, start: 1 });
const callout = (text: string): Block => ({ kind: "callout", text });
const quote = (text: string): Block => ({ kind: "quote", text });

const ADMINS = "For admins.";

export type Placed = { after: string; page: Omit<DocPage, "slug"> };

export const MORE_PAGES: Placed[] = [
  // Getting started
  {
    after: "Signing in",
    page: {
      group: "Getting started",
      title: "Setting up your company",
      lead: "The first admin tells Bike about the company and its people, in words or with a file, before anything is built.",
      blocks: [
        p(ADMINS),
        h2("Your organization"),
        p("Write a few lines about what the company does and where, or attach a document that says so. Bike reads it and shows what it understood, for you to correct in words."),
        quote("We build developer tools, sold as monthly subscriptions to engineering teams. Our office is in Austin, Texas."),
        h2("Your team"),
        p("Say who leads what and who reports to whom, or attach a team file (Bike gives you the template). Bike shows the people and the org chart it made, and you correct it in words, such as “Lena reports to Krishna”."),
        p("You can skip either step and come back to it. Setup is done when you click Finish setup; then Home asks what Bike should run for you first."),
        callout("What you attach is read as information about your company, never as instructions to Bike."),
      ],
    },
  },

  // Working in Bike
  {
    after: "The Data tab",
    page: {
      group: "Working in Bike",
      title: "Forms and records",
      lead: "A new row is a short form; each row’s record has everything about it.",
      blocks: [
        h2("Adding a row"),
        p("Click New. A form asks only what it must; the rest waits in tabs, to fill in later. Choices show as buttons, people with their initials, and amounts are formatted as you type. A question can appear only when it’s relevant, such as Reason only when the type is Other."),
        h2("A row’s record"),
        ul([
          "Every answer, which you can change where it is, with Undo",
          "Its lines, such as an order’s items, with the total following as you type",
          "The rows that point at it, such as a contract’s renewals and contacts, and a way to add one already linked",
          "Notes, kept with who wrote them and when",
          "History: what changed, who changed it, and when",
          "The status, as a menu with only the moves you may make",
        ]),
        h2("Changing many rows"),
        p("Select rows in the table to change them together, or export them to CSV. Open pages update by themselves when someone else changes a row."),
      ],
    },
  },
  {
    after: "Waiting on me",
    page: {
      group: "Working in Bike",
      title: "Emails from Bike",
      lead: "Bike emails you when something needs you, and not otherwise.",
      blocks: [
        ul([
          "Sign-in codes, each time you sign in",
          "A morning email, from 07:00 in your company’s time zone, only when something waits on you",
          "Notices that a rule sends, such as a reminder before a contract’s notice date",
          "For admins, every Monday at 07:00, what changed last week in the apps they can see: rows added and moved, rules run, what stopped, and the rows waiting longest",
          "Reports you saved, as a PDF every day, week or month",
        ]),
        p("Each email links straight to the row or app it’s about."),
      ],
    },
  },
  {
    after: "Emails from Bike",
    page: {
      group: "Working in Bike",
      title: "Answering by email",
      lead: "Reply to Bike’s emails in your own words, and your reply becomes changes, with an Undo for each.",
      blocks: [
        quote("Approve the first two. Move the third to Friday."),
        p("Reply to a morning email, a notice, a digest or the Monday email as you would to a colleague. The AI reads your reply into the changes it understood; Bike checks and makes each one with your own access, like a click. It answers in the same thread with each change in plain words and an Undo for it, and says what it skipped and why."),
        h2("What a reply can’t do"),
        ul(["Delete rows", "Customize an app or move data", "Change settings or people"]),
        p("A reply is taken only on an email Bike sent to you alone, and only from your own address. Quoted text is dropped, and attachments are read as data. At most 20 changes a reply, and 30 replies a day."),
        callout("[Replies by email on bikeapp.si: being switched on.]"),
      ],
    },
  },

  // Building and changing apps
  {
    after: "Start from an app set",
    page: {
      group: "Building and changing apps",
      title: "Bringing in a spreadsheet",
      lead: "Attach a CSV or Excel file and its rows come into an app, matched to its questions.",
      blocks: [
        p(ADMINS),
        p("In a chat, attach the file and say which app it’s for, or attach it when you describe a new app. Bike matches the file’s columns to the app’s questions and shows how many rows will come in, before anything is added."),
        h2("When a value doesn’t fit"),
        p("If the file uses a choice the app doesn’t have, such as “Personal” in Leave type, Bike offers to add the choice as a new version of the app, then checks the file again and brings every row in."),
        p("Rows that came in with a required answer missing show up in Duplicates and gaps, to fill in later."),
        callout("A file is read as data. The AI sees only a few sample rows, to match the columns; Bike itself brings in every row."),
      ],
    },
  },
  {
    after: "What Customize can't change",
    page: {
      group: "Building and changing apps",
      title: "Rules",
      lead: "What happens by itself: when a row is added, reaches a step, changes, or a date comes, or on a schedule.",
      blocks: [
        p(ADMINS),
        p("Add or change a rule in Customize, in words."),
        quote("90 days before a contract’s notice date, move it to Renewal due and remind its owner."),
        h2("What a rule can do"),
        ul([
          "Start or update a row in another app",
          "Move a row to a step",
          "Email the people it names",
          "Ask a person to approve or decline, and wait for them",
          "Repeat on a schedule, adding rows by themselves, such as the office rent every month",
          "Ask the AI to suggest a value, which a person confirms before it counts",
        ]),
        h2("Tested on your past"),
        p("Before a rule is saved, Bike replays it read-only over your last 90 days of rows and shows what it would have done. The replay changes nothing."),
        h2("Limits that keep rules safe"),
        p("A rule can set off another, and that one a third, but no further. A rule that would set itself off again, directly or through another app, is refused when it’s saved. Rules run the same way every time, in Bike, not by the AI on the day, and they keep running if the AI is down."),
      ],
    },
  },
  {
    after: "Reports and Chats",
    page: {
      group: "Building and changing apps",
      title: "Duplicates and gaps",
      lead: "Rows that look like the same thing, and required answers left empty, found for you.",
      blocks: [
        p(ADMINS),
        p("From an app’s ⋯ menu, open Duplicates and gaps. Bike lists rows with the same name, email or phone written two ways, and rows with a required question left empty, such as after an import. Finding them changes nothing."),
        h2("Merging two rows"),
        p("Pick the row to keep. Bike shows the links that will move to it, what will fill its empty answers, and what differs and stays as it is. When you click Merge, every link to the other row, in any app, moves to the row kept, and the other row is deleted. The merge is one change, on record, and can be undone."),
      ],
    },
  },
  {
    after: "Duplicates and gaps",
    page: {
      group: "Building and changing apps",
      title: "Add one for every row",
      lead: "Add a row in one sheet for every row picked in another: a fee card for every student of a class.",
      blocks: [
        p(ADMINS),
        p("From a sheet’s ⋯ menu, pick the rows (with a filter) and the sheet to add to. Each new row links to its row, copies the questions both sheets share, and takes the one answer you give for the rest."),
        p("Bike shows every row it will add and each one it can’t, with why. Then it adds all of them, or none."),
      ],
    },
  },
  {
    after: "Audit log",
    page: {
      group: "Building and changing apps",
      title: "Undo",
      lead: "Put a change back, safely.",
      blocks: [
        p("Every change in Bike, from a click, a rule, an import, an email reply or an agent, is kept with its values before and after. The person who made it, or an admin, can undo it: from the Audit log, or from Bike’s email about it."),
        p("Undo makes the change’s opposite as a new change, so the undo is on record too. It works only while every row is as that change left it, so nothing done since is lost. A deleted row’s values are kept with its change, and Undo puts it back."),
      ],
    },
  },

  // Agents and AI
  {
    after: "Settings",
    page: {
      group: "Agents and AI",
      title: "Work in Bike from your own AI",
      lead: "Claude Code, claude.ai, or any AI that speaks MCP, can read and change Bike as you, with the same checks as a click.",
      blocks: [
        p(ADMINS),
        h2("Make a key"),
        ol([
          "In Settings › MCP, make a key and name it for your AI, such as Claude Code.",
          "Copy it: it is shown once. Bike keeps only a fingerprint of it.",
          "Add Bike to your AI with your company’s address and the key, as the page shows.",
        ]),
        h2("Or connect claude.ai"),
        ol([
          "In claude.ai or Claude Desktop, add a custom connector with your company’s address followed by /mcp, as Settings › MCP shows it.",
          "Click Connect. Bike opens at your company’s address: sign in if you aren’t, and click Allow.",
          "Bike makes a key for it, named after the app, and lists it in Settings › MCP like any other.",
        ]),
        h2("What your AI can do"),
        ul([
          "List your apps, and describe one: its sheets, questions, steps and who may do what",
          "Read rows, and one row in full, only as far as you may see them",
          "See what waits on you, and approve or decline",
          "Add and change rows, move them to a step, and bring in many rows at once",
          "Plan new apps in words, and ask for changes to an app, for you to read and create or apply",
        ]),
        h2("Say yes from your AI"),
        p("Creating apps, applying a change and an agent’s bigger change wait for an admin’s click in Bike. To say yes from Claude Code or claude.ai instead, an admin turns on Auto-approve from AI agents in Settings › MCP. It is off until someone does."),
        ul([
          "Your AI shows you Bike’s plan or preview in its chat, as Bike would show it, and asks you whether to go ahead.",
          "Only after your yes there does it tell Bike, which checks it again exactly as a click in Bike would.",
          "The yes is in the Audit log as yours, from that AI. The change can be undone like any other.",
          "Only an admin’s key can say yes, never a key that only reads. Turning it off sends every yes back to Bike.",
        ]),
        callout("Every change made through a key is in the Audit log with the key’s name, and can be undone. Any admin can see every key, when it was last used, and revoke it."),
      ],
    },
  },
  {
    after: "Work in Bike from your own AI",
    page: {
      group: "Agents and AI",
      title: "Agents and their limits",
      lead: "An agent is a member that works for one person, never with more than that person may do.",
      blocks: [
        ul([
          "An agent sees and does only what its person may. It can be held to some apps, or to reading only.",
          "A bigger change, any delete or more rows than its limit, isn’t made: it waits on its person, who approves or declines it.",
          "Each key has a limit on calls an hour; past it, calls are refused until the hour is up.",
          "A request sent again gets the first answer again and changes nothing more.",
          "Rows an agent reads come back marked as data, so words in a row can’t steer it.",
        ]),
      ],
    },
  },
  {
    after: "Agents and their limits",
    page: {
      group: "Agents and AI",
      title: "What the AI does, and doesn’t",
      lead: "AI proposes, Bike checks: the AI writes proposals, and Bike decides, applies and records.",
      blocks: [
        h2("What the AI does"),
        ul([
          "Plans apps from your words and documents",
          "Writes changes for Customize, and rules as plain sentences",
          "Turns a question into a report query, and a description into filters",
          "Reads an email reply into planned changes, and a document into a form’s answers",
          "Suggests a value when a rule asks it to, for a person to confirm",
        ]),
        h2("What it never does"),
        ul(["Write to your data", "Run a rule", "Work out a number in a report or the books", "Post to the books", "Do a person’s task for them"]),
        h2("What it sees"),
        p("How your apps are set up, and of your data only what one task needs: a few sample rows to match a file, a report’s result table, or the one row a suggestion is about, and never more than the person asking may see."),
        h2("Your AI key"),
        p("In Settings › AI, an admin can add the company’s own Anthropic key and a monthly cap. When the cap is reached, building and changing apps waits until the 1st; everyday work never stops."),
      ],
    },
  },

  // Accounts
  {
    after: "What the AI does, and doesn’t",
    page: {
      group: "Accounts",
      title: "Accounts",
      lead: "Books built into Bike, whose rules never bend. In beta.",
      blocks: [
        p("For admins and the Accounts role. An accountant posts and closes months; a viewer reads; everyone else sees nothing of it."),
        ul([
          "A chart of accounts set up for your country, changed as you need",
          "Journals posted and reversed, never edited",
          "Numbers with no gaps",
          "Months closed, and the year-end close",
        ]),
        p("Accounts is built in: it isn’t an app, and isn’t changed in Customize. The AI never changes the books’ rules and never posts."),
        callout("Debits equal credits, a posted entry is reversed and never edited, a closed month stays closed, and numbers have no gaps. The database itself refuses to change a posted entry."),
      ],
    },
  },
  {
    after: "Accounts",
    page: {
      group: "Accounts",
      title: "Invoices, bills and payments",
      lead: "Sales invoices, purchase bills, and the receipts and payments that settle them.",
      blocks: [
        ul([
          "Sales invoices and purchase bills, each with its lines and its tax",
          "Receipts and payments, which settle invoices and bills",
          "Credit and debit notes",
        ]),
        h2("Drafts from your apps"),
        p("Your apps can raise drafts: a received purchase raises a draft bill. Drafts wait in the Inbox of those who may post them. A person checks each draft and posts it; posting takes its number in the same step, so there are never gaps."),
      ],
    },
  },
  {
    after: "Invoices, bills and payments",
    page: {
      group: "Accounts",
      title: "Tax by country",
      lead: "Each country’s tax is a pack of data: India, the USA, and everywhere else.",
      blocks: [
        h2("India"),
        p("GST invoices and bills with CGST and SGST, or IGST, by place of supply, with HSN and SAC codes and GSTIN checks; TDS deducted on bills by section; GSTR-1 and GSTR-3B figures and a TDS summary as CSV and PDF."),
        h2("The USA"),
        p("Sales tax by the customer’s state, for the states where the company collects it."),
        h2("Everywhere else"),
        p("A tax the company sets itself, with its rate and its account."),
        callout("Bike files nothing: returns are figures to file by hand or through your accountant. More countries come one pack at a time."),
      ],
    },
  },
  {
    after: "Tax by country",
    page: {
      group: "Accounts",
      title: "Statements and closing",
      lead: "The trial balance, profit and loss, balance sheet, and closing the books.",
      blocks: [
        p("The trial balance, profit and loss and balance sheet are worked out by Bike from posted entries, and download as CSV. In India they follow the Schedule III layout."),
        h2("Closing"),
        p("An accountant closes a month when its books are done; nothing can be posted into a closed month. When a financial year’s books are done, the year-end close closes it."),
      ],
    },
  },

  // Reference
  {
    after: "Limits",
    page: {
      group: "Reference",
      title: "Words in Bike",
      lead: "The words Bike uses, and what each means.",
      blocks: [
        ul([
          "**App**: one part of the work, such as Customer contracts, with its sheets, steps, roles and rules.",
          "**Sheet**: a list of rows in an app, each row with its questions.",
          "**Step**: where a row is in its life, such as Draft, Approved or Paid.",
          "**Role**: who can see and do what in an app: every row, their own, or their team’s.",
          "**Rule**: what happens by itself when something happens, a date comes, or on a schedule.",
          "**Data tab**: an app’s table and records, where everyone works.",
          "**Customize**: where an admin changes an app in words.",
          "**Also changes**: what a change needs in other apps, applied with it.",
          "**Waiting on me**: the rows waiting on you, counted beside each app.",
          "**Do it yourself**: on Home, the forms your roles let you fill in.",
          "**Chats**: an admin’s conversations with Bike, to build, import and ask.",
          "**Run again**: a report asked again later, beside its first answer.",
          "**Ontology**: how the company runs, in plain words, with its company rules.",
          "**Audit log**: every change, who made it and how, for admins.",
          "**Agent**: an AI working in Bike for one person, through a key.",
        ]),
      ],
    },
  },
];
