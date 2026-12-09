date: 2026-12-08
series: feature

# Customize: change an app by saying what should change

Every company changes how it works. A new approval step, a field nobody needed last year, a rule that should fire later. In Bike, an admin makes that change by writing it down in plain words, reading exactly what will change, and clicking Apply. This post walks through how that works and why it is built the way it is.

## Where it lives

Open any app in Bike and you see two tabs beside its name: Data and Customize. Data is where the team works: the table, the board, the records. Customize is for admins only. It opens straight to a chat on the left, with the app itself on the right, described in two ways you can switch between: as a picture, and as plain text.

The plain text is the app, written out. Its sheets and their questions. Its steps, and who may move a row from one to the next. Who sees every row, only their own, or their team's. What happens when a row is added, reaches a step, changes, or when a date comes. The picture draws the same thing: the steps as a flow, who can see and do what as a grid.

![Customize beside Customer contracts: say what should change, with how the app works now, pictured and as plain text](app-customize-chat.jpg)

Both are drawn by Bike from the app itself, never written by the AI. That matters later: when you read "how this app works", you are reading the truth, not a summary that might be out of date.

## Write the change the way you would say it

Say the sales team wants a legal check on big contracts. The admin writes:

> Add a Legal review step before Signed, only for contracts over $50,000.

Bike answers with the change in plain words, and a preview of the app as it will be after the change. The summary line says what the preview holds, for example that it adds three new things and changes one. New parts are marked in green. Changed parts are marked in amber, with the old words struck through, so you can read the before and the after in one place.

If the request isn't clear, Bike asks one question with choices rather than guessing. "Over $50,000: the contract's value, or its yearly value?" Pick one, and the preview updates. If the preview isn't right, reply to adjust it: "Only Lena and Wade can approve that step." Each reply makes a new preview. Nothing changes in the app while you talk.

## What you can change

Everything an app is:

- Sheets and their questions: add one, rename it, make it required, give it choices or a default.
- Steps: add one, say who may move a row on, and which steps can't be skipped while a condition holds.
- Who sees what: every row, only their own, or their team's.
- Rules: what happens when a row is added, reaches a step, changes, or a date comes.
- Forms: their tabs, what a new row asks first, and questions shown only when they apply.
- Connections to other apps, such as a typed customer name that becomes a link to the Customers app.

Customize also answers questions about how an app works ("Who can delete a contract?") and gives advice it has checked against the app.

## See what it does before it happens

A preview is more than the new wording. Before you click Apply, Bike shows four things.

- **The app, pictured.** The steps and who can do what, drawn, beside the same app in plain text.
- **Today's rows.** What the change does to the rows you already have: which ones move, and which gain a value.
- **Also changes.** Connections and rules in other apps that read what you are changing are checked and changed with it, and listed, so a rename in Contracts doesn't quietly break a rule in Invoices.
- **Rules replayed.** A new or changed rule is run, read only, over your last 90 days, so you see what it would have done before it does anything.

Then an admin clicks Apply. Until that click, nothing is live. This is one of the few rules in Bike that never bends: AI proposes, Bike checks, and a person confirms.

## A change that moves data shows every row first

Some changes only add things. Others move data. Turning a typed customer name into a link to the Customers app is the classic case: every existing contract has to find its customer.

Bike never guesses here. The preview lists every row it can match and every row it can't. If even one row can't be matched, nothing moves, and Bike says why in plain words and lists those rows, so you can fix them first. When the move does run, the old typed values are kept, read only, beside the new links, so anyone can check the move and it can be undone.

## The same door for Claude Code

Admins can also change an app from their own AI. Connect Claude Code (or any MCP client) to Bike with a key, and ask it for a change. Claude Code sends the request to Bike's Customize; Bike makes the same preview it would make for a person, and Claude Code gets a link to it. Nothing changes until the admin opens that preview and clicks Apply.

![Claude Code asks Bike to swap the per-deal reminders for one 7:00 team digest; Bike makes a preview and nothing changes until the admin clicks Apply](cc-customize.jpg)

![The change Claude Code asked for, previewed in Customize: the old rule struck through, the digest in its place, and Apply](bike-customize-preview.jpg)

There is no back door. A change from Claude Code is checked the same way, waits for the same click, and lands on the Audit log the same way as one typed in Bike.

## Why it is built this way

Three reasons.

**The AI writes the plan; Bike runs it.** The AI's job in Customize is to turn your words into a precise change to the app. It never touches your data and never runs a rule. Bike checks the change against the app, shows it, and applies it in one step when a person says yes. So the AI costs money once, when you make a change, and the everyday work afterwards runs without it.

**Reading beats trusting.** A preview in plain words, with today's rows and the rules replayed, lets an admin who isn't technical see exactly what will happen. You don't have to trust that the AI understood you: you can read what it understood.

**Nothing is lost.** Every version of an app is kept. Every change is on the Audit log, with who made it, the way it came in (Bike or an agent), and the before and after. If a change turns out wrong, it can be undone.

## Try it

Start free, build an app from how your team already works, then open Customize and change one thing. The [Customize page](/product/customize) has more detail, and the [docs](/docs/customize) walk through it step by step.
