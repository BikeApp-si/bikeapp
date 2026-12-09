date: 2026-12-15
series: feature

# Everyday work: tables, boards, records and forms, point and click for everyone

Admins build Bike's apps with words. Everyone else never has to. The people who use Bike all day work in plain tables, boards, records and forms, with an Inbox that says what is theirs to do. Everyday work uses almost no AI, so it stays fast, cheap and predictable. This post walks through what a person sees from the moment they open Bike.

## Home: where the day starts

Each person's Home shows their apps, and under Do it yourself, the forms their roles let them fill in, most used first: ask for time off, file an expense, log a request. An employee doesn't see a menu of every app in the company. They see the ones they use.

The screenshots in this post come from Fernwood Labs, a test company with sample data that we use to show Bike. Maya is one of its sample employees.

![Maya's Home: her own everyday jobs, and only the apps she uses](app-employee-home.jpg)

## Tables

Every app opens on its Data tab, and the Data tab opens on a table. It works the way you expect a good spreadsheet to work, without anyone being able to break it.

- Filter and sort any column.
- Show, hide, reorder and resize columns; they stay as you left them.
- Save a view, for yourself or shared with everyone who sees the sheet.
- Group rows by step, person, team, choice or month, with subtotals.
- Search the sheet: press / and type.
- Change any answer right in the table, with Undo.
- Add a row at the bottom of the table.
- Select many rows to change them together, or export them to CSV.

You can also describe the rows you want in plain words, such as "contracts over $50,000 that renew this year", and get the filters. Pages update by themselves when someone else changes a row, so two people looking at the same table see the same thing.

![Customer contracts as a table: each contract's value, dates, owner and step, with a cell being changed](app-table.jpg)

## Boards

Anything that moves through steps can be seen as a board: a column for each step, a card for each row. Drag a card to the next step and Bike makes the same checks it makes anywhere else. If a step can only be entered by certain people, or a contract over a certain value has to pass Legal review first, the board won't let a card skip it.

![Customer contracts as a board by step, each card with its value and dates](app-board.jpg)

## Records

Click a row and its record opens beside the table, with everything about it in one place:

- Every answer, which you can change where it is, with Undo
- Its lines, such as an order's items, with the total following as you type
- The rows that point at it, such as a contract's renewals and contacts, with a way to add one already linked
- Notes, kept with who wrote them and when
- History: what changed, who changed it, and when
- The status, as a menu with only the moves you may make

Linked rows are previewed when you hover them, so you can see a customer's details from a contract without leaving it.

![A contract's record beside the table, with its details, history, renewals and contacts](app-record.jpg)

## Forms

A new row is a short form that reads like a document rather than a database screen. It asks only what it must; the rest waits in tabs, to fill in later. Choices show as buttons, people with their initials, and amounts are formatted as you type. A question can appear only when it applies, such as a reason only when the type is Other, or a receipt only when the amount is over a limit.

Here Maya asks for time off, right in the table.

![Maya asking for time off, right in the table](app-form.jpg)

## ⌘K: everything one search away

Press ⌘K, or click Search at the top of the sidebar, to go to any app, row or page you may see, or to start a new row. Tables can be worked from the keyboard too: move through them, open rows and change their status without reaching for the mouse.

![⌘K: every app and every everyday job, one search away](app-command.jpg)

## What's waiting on you

Nobody should have to go looking for their own work. Bike brings it to them in four places.

- **Waiting on me.** A count beside each app in the sidebar of what waits on you, and the same view in every table.
- **The Inbox.** To do: everything waiting on you, across apps. Waiting on others: rows you sent that wait on someone else, and on whom. Updates: what others did to the rows you sent, are named in, or were asked about, newest first.
- **A morning email.** From 07:00 in your company's time zone, and only when something waits on you. No email on a quiet day.
- **Notices from rules.** Such as a reminder before a contract's notice date, linking straight to the row.

When a manager approves a time-off request from their Inbox, the person who asked sees it in their Updates. Nobody needs to send a message to say it's done.

## What an employee sees, and what they don't

Every app says who can see and do what: every row, only their own, or their team's. Bike checks it on every read and write, and the database checks it again on its own.

So an employee asking for time off sees their own requests and nothing else. Their sidebar shows only the apps they use.

![Maya's Time off: only her own requests, and only the apps she uses in her sidebar](app-employee.jpg)

An admin opening the same app sees everyone's requests, each with its step and the balance after it. Same app, same table, different rows, decided by the app's roles rather than by anyone remembering to hide a column.

![Time off for an admin: everyone's requests, their step and the balance after](app-timeoff-admin.jpg)

A manager in between sees their team's requests, down the chain, because roles follow who reports to whom.

## Why everyday work uses almost no AI

The AI's work happens once, when an admin builds or changes an app. After that, every form, table, board, step, rule and reminder runs in Bike's own engine. That is a choice, not a limitation.

**Fast.** Clicking Save doesn't wait for a model to think.

**Cheap.** A company pays for AI when it changes how it works, not every time someone files an expense.

**Predictable.** The same click does the same thing every time, checked the same way.

**The day runs without AI.** If the AI service is down, people keep working: forms, tables, rules, reminders and emails all keep going.

Every change a person makes, by a click in a table, a drag on a board or a form, goes through the same door as everything else in Bike: checked against the app, checked against their access, recorded in the Audit log, and undoable.

## Try it

Open any app's Data tab, change a value straight in the table, then drag a card on the board and open the record to see both changes in its History. The [Everyday work page](/product/everyday-work) has more detail, and the docs cover [the Data tab](/docs/the-data-tab), [forms and records](/docs/forms-and-records), [your Inbox](/docs/your-inbox) and [search with ⌘K](/docs/search-with-k).
