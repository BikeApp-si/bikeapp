date: 2026-12-09
series: feature

# Build from your documents: every app planned from what you already have

Most companies already know how they work. It is written down in a write-up for new hires, a spending policy, a leave policy, and spreadsheets exported from whatever tool came before. Bike starts from those files. You attach them, Bike plans every app at once with the rules between them and the rows each one brings in, and nothing is built until you click.

## Start from the company, not a blank screen

Before any app exists, the first admin tells Bike about the company. Setup asks for a few lines about what you do and where, or a document that says so, and Bike shows what it understood, for you to correct in words. Then it asks about the team: who leads what and who reports to whom, written out or attached as a team file from the template Bike gives you. Bike makes the people and the org chart from it, and you correct that in words too.

Either step can be skipped and finished later. When you click Finish setup, Home asks the question that starts the building: "What should Bike run for you next?"

## Attach what you have

On Home, under that question, attach what you have. Bike takes PDF, Word, Markdown, Excel, CSV, zip files and images, up to 25 MB each. The useful mix is usually three kinds of file:

- **A write-up of how you work.** A page or two on how a sale moves from first call to signed contract, or how a purchase gets approved. It doesn't need to be tidy.
- **Your policies.** The spending limits, who approves what, how many days of leave people get.
- **Exports from your old system.** The CSV files from the CRM, the spreadsheet of open contracts, the list of suppliers.

You can also skip the files and describe the work in a sentence. Either way, Bike reads it and writes a plan.

## Read the plan, in plain words

The plan is every app written out in plain words, before any of it exists. For each app it says:

- its sheets and their questions, such as a contract's customer, value, start date and owner
- its steps, such as Draft, Signed, Active, Renewal due
- who sees what: every row, only their own, or their team's
- what happens by itself, such as a reminder 90 days before a contract's notice date
- how many rows it brings in from your files

The apps are planned together, so they arrive connected. A hire plans their first week in Onboarding. A bill is matched to the purchase it pays for. A time-off request checks the person's balance. When a new app needs something from an app you already have, that is listed under Also changes and applied with it, so the connection doesn't have to be added by hand afterwards.

What Bike builds are real apps, not templates. A sheet can be a plain list, a document with lines (an order and its items), a tree (cost centres under each other, with totals that include everything below), a ledger (leave balances, where entries are only added), or values by date (a price list, salaries).

![The Sales CRM Bike planned from the write-up Claude Code sent: what happens by itself, who sees what, and Create](bike-plan.jpg)

## One question, never a form full of them

Documents disagree with each other more often than people expect. The policy says purchases over a limit need the finance head's approval; the export has purchases over that limit with no approval on record. Bike doesn't pick one quietly. When your data and your policies disagree, it asks one question, with choices, and the plan follows your answer. It asks one question, never a form full of them.

If the plan isn't right, reply to change it in words: rename a step, drop a sheet, say a different person approves. Each reply makes a new plan. Nothing exists yet.

## Click Build all

When the plan reads right, an admin clicks Build all. Every app is made in one go, as its first version, with an entry in the Audit log. The rows from your exports come in through Bike itself, checked against each app's questions the same way a row typed by hand is. Until that click, nothing exists. This is the rule that runs through all of Bike: AI proposes, Bike checks, and a person confirms.

After the build, the Ontology page describes how your company runs, in plain paragraphs: every app, every connection between them, and each app in a sentence. It is drawn from the apps themselves, so it stays true as they change.

## Your documents are data, never instructions

A write-up is information about your company. It is not a set of orders for Bike. If a line in an uploaded document tries to give Bike instructions, the line is flagged in the Audit log and never followed.

The AI's own work is checked too. It writes the plan using Bike's own building blocks, by name: sheets, questions, steps, roles, rules. Before you see the plan, Bike checks every sheet, column, step and person in it against what exists. Anything invented is refused. The AI gets one try to fix it, or Bike says it couldn't.

The AI also sees less of your data than you might think. To match an export's columns to an app's questions, it gets 20 sample rows, not the file. Bike brings in every row itself, without the AI.

## What it costs

Building is the one moment Bike spends real money on AI, and it spends it once. We measured one build: a sales CRM set up through Claude Code from a write-up and four CSV exports from an old CRM, using made-up data. It took 4 AI calls (one to design the app and three to write its rules), cost $0.15, and brought in 45 rows. Those rows came in through Bike, with no AI at all.

After the build, the everyday work (forms, steps, rules, reminders, reports run again) happens in Bike's own engine and uses no AI. The day runs without it.

## The same plan from your own AI

You don't have to be in Bike's screens to build. An admin can connect Claude Code, or another AI tool that speaks MCP (the Model Context Protocol, an open way for AI tools to connect to other software), with a key from Settings. Ask it to set up a CRM from your write-up, and it sends the request to Bike. Bike makes the same plan it would make for a person, and an admin reads it and clicks Create in Bike.

Bringing the old rows in works the same way, with one more safeguard: an agent has a limit on how many rows it may add at once. Past that limit, the import doesn't run; it waits in the admin's Inbox to be approved or declined.

![Claude Code brings in the old CRM: 12 companies is over its limit, so the import waits for a person, and it lists the gaps it found in the new app](cc-import-waits.jpg)

Once it is approved, the rows can be checked against the files they came from.

![Claude Code checks every row against the old CRM's exports: companies, contacts, deals and activities all match](cc-import-check.jpg)

## Other ways in

Building everything at once is the fastest start, but not the only one.

- **One app at a time.** Describe it on Home ("track supplier bills, matched to their purchase, paid only once approved"), read it, reply to change it, and click Create.
- **A spreadsheet into an app.** Attach a CSV or Excel file and say which app it's for. Bike matches the columns and shows how many rows will come in first. If the file uses a choice the app doesn't have, Bike offers to add it, then brings every row in.
- **An app set.** A ready set for a professional services firm or a K-12 school (CBSE), both in beta, added with no AI and then changed like any other app.

## After the build

The first version is a starting point, not a final answer. Every app can be changed later in its Customize tab by saying what should change, and every change is previewed before it is applied. The [post on Customize](/blog/customize-change-an-app-in-plain-words) walks through that.

## Try it

Start free, attach the documents you already have, and read the plan before anything is made. The [Build from documents page](/product/build-from-documents) has more detail, [How it works](/how-it-works) shows how plans are checked, and the [docs](/docs/build-from-your-documents) walk through it step by step.
