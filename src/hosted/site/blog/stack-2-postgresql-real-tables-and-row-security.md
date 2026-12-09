date: 2026-12-13
series: stack

# The stack behind Bike, part 2: PostgreSQL, real tables and row security

The database is where a company's facts live, so it is where most of Bike's promises are really kept. This second part of our series on how Bike is built goes into PostgreSQL: a separate space for each company, real typed tables built from each app, row-level security so that everyone sees only their part, and the one door every change goes through.

## Why the database matters most

In [part 1](/blog/stack-1-one-node-service-pages-drawn-on-the-server) we described Bike as one program that draws pages on the server. That program can be restarted, upgraded or replaced. Your data can't. If the database lets a wrong value in, shows a row to the wrong person, or loses a change, no amount of care in the screens makes up for it.

So we asked the database to do as much of the checking as it can, and made it the second lock behind Bike's own engine, the kernel. If the kernel ever made a mistake, the database would still refuse.

Bike uses **PostgreSQL**, version 17: a free, open-source database, developed in the open for decades and used by companies of every size. Bike talks to it through a small library called postgres.js.

## One company, one schema

A PostgreSQL database can be divided into schemas: named spaces, each holding its own set of tables. Bike gives every company its own schema, named after its address. Your company's tables live in your company's schema, and nobody else's rows are in them.

A few things are shared across the whole service, such as the list of companies and their addresses, and these live in a schema of their own. On your own server, the open-source Bike runs one company, so there is one company schema.

Separate schemas make some things simple that are otherwise hard: one company's tables can be changed, backed up or moved without touching anyone else's, and a mistake in a query can't wander into another company's data, because those tables aren't in the space it's looking at. On top of that, row security, below, refuses any row unless the work in hand names its company.

![One company, one schema: each company’s apps are real tables in a schema of its own](blog-stack-2-schemas.png "Sample companies, invented.")

## Real tables, built from the app file

Every app in Bike is described by an app file: its sheets, their questions, the steps, who can do what, and the rules. When an admin creates or changes an app, Bike compiles that file into real PostgreSQL tables.

- **One table per sheet.** A Contracts app with a Contracts sheet and a Lines sheet becomes two tables.
- **A typed column per question.** Money is stored as whole cents, so no rounding creeps in. Dates are dates. Numbers are numbers. Text is text.
- **Choices are checked.** A choice question can only hold one of its choices, and a step column only one of the app's steps. The database itself refuses anything else.
- **Links are real.** A question that links to a customer holds a reference to that customer's row, which the database keeps true. A person question points at a real person in the company.
- **Unique means unique.** A question marked unique, such as an invoice number, is enforced by the database, ignoring capitals and spaces around it.
- **What is looked up is indexed.** Links and steps get indexes, lookups prepared ahead, so finding a customer's contracts or a step's rows stays quick as the data grows.
- **Ledgers only grow.** A ledger sheet, such as the entries in Accounts, has a guard in the database that refuses any edit or removal: entries are only added, and a wrong one is reversed.

Each column is named by the question's fixed id, not its label, so renaming a question changes nothing in the database.

## Changing an app without losing anything

Apps change. When an admin applies a new version of an app, Bike works out what is different and changes the tables to match, all in one step. Either the whole change goes in, or none of it does.

A new version only adds: new tables, new columns, wider lists of allowed choices. Nothing is dropped. A question taken out of an app keeps its column and its values, read only, so nothing is lost and the change can be checked and undone.

A change that would move data, such as turning a typed customer name into a link to the Customers app, is different. It is shown first in Customize, with every row it would change and every row it couldn't match, and nothing runs until an admin clicks Apply. If even one row can't be matched, nothing moves.

## Row security: everyone sees only their part

Row-level security is a PostgreSQL feature that decides, row by row, which rows a given piece of work may read or change. Bike uses it on every table of a company's schema.

It works like this:

1. **Bike connects as a role that owns nothing.** A database role is like a user account for software. Bike's everyday role can't switch row security off, and can't rewrite the record of what happened. Only a separate owner role may build and change tables, and Bike uses it only when an app is installed or changed.
2. **Every piece of work names its company and its person.** Whether it starts as a page someone opened, an agent's call, an email reply or a background job, Bike tells the database, at the start of each step, which company it is for and who is asking.
3. **Rows show only for the company named.** Every table carries a policy that hides every row unless the work in hand names this company. Work that names no company sees no company's rows.
4. **Each sheet follows its app's roles.** The roles and scopes in the app file, who may see every row, only their own, or their team's, are turned into database policies for that sheet's table. "Their team" means the person and everyone below them in the manager chain.
5. **Private things stay private.** A person's chats with Bike are theirs alone.

The same rules are checked by the kernel before anything reaches the database. So there are two locks: the kernel decides, and the database checks the kernel. The AI and every agent see only what their person may, because they read through the same doors.

The record itself is protected the same way. The tables that hold the history, every change set, every change, the Audit log's events, notes, app versions and the log of AI calls, can only be added to. Bike's own role isn't allowed to edit or remove them.

![Row security: on one time-off table, Maya sees her own requests and her manager sees the team’s](blog-stack-2-rows.png "A sample company, invented.")

## One door for every change

Every change to a company's rows comes through one function in the kernel, whether it starts as a click, an agent's call over MCP, an import, an email reply or a rule. A call can hold any number of changes, and they run in one transaction: the database's way of making several changes count as one, all or nothing.

Inside that transaction, each change is:

1. checked against the app file, so a value must fit its question;
2. checked for access, the person's role and scope;
3. applied to the real tables, with stored totals and worked-out values updated;
4. followed by the rules it sets off, at most three levels deep;
5. recorded in a change set: who made it (a person or an agent), the way it came in, and every row's values before and after.

If anything fails, nothing is kept. Undo works from the same record: it applies a change set's opposite as a new change set, so even an undo is on the Audit log. Follow-up work, such as an email a rule asks for, is written in the same transaction, so it exists only if the change does. Once the change is saved, the database announces which sheets changed, and open pages refresh themselves with their own person's access.

## Why not one big pile of JSON

A common way to build flexible business software is to store every record in one large table, each record as a document in JSON, a flexible text format for data. It is easy to build: adding a field is just writing a new key, and no tables ever change.

We chose not to, for reasons a customer feels:

- **The database can't check what it can't see.** In a pile of documents, a date can quietly be "next Tuesday" and a link can point at nothing. With real columns, PostgreSQL refuses wrong values itself.
- **Speed at size.** Sums, filters and lookups over typed, indexed columns stay quick as records grow. Over documents, each needs special care.
- **Row security fits real tables.** A policy per sheet, built from the app's roles, is clear and checkable. Doing the same over one shared table of mixed documents is harder to get right.
- **Your data is readable.** Anyone with a standard SQL tool can open a Bike database and see tables that look like the apps: Contracts, Customers, Invoices, with sensible columns. That is part of what "yours to take anywhere" means.

We do use JSON where it fits. A file question's details are stored that way, and the record of each change keeps its before and after values as JSON, because history should hold exactly what was there, whatever shape the app had then.

## The honest trade-offs

- **Some changes are real work.** Changing what kind of value a question holds means moving data. Bike can make some of these moves, such as typed text into a link or a choice into plain text, previewed row by row and refused if any row can't be matched. Others it refuses with a plain reason, rather than changing your data quietly.
- **More for us to build.** Compiling app files into tables, policies and checks is harder than storing documents. We think that work belongs with us, not with your data.
- **Many tables.** A schema per company and a table per sheet means a hosted service holds a lot of tables. PostgreSQL handles that well, and it is the price of keeping each company apart.

Agents' reads can also go to a read-only copy of the database when one is set up, so a busy agent asking many questions doesn't slow down the people working.

## Read more

The [security page](/security) lists everything Bike never trades away, and [How it works](/how-it-works) follows a change from a person's words to the database. For where all this came from, our history of ERP has reached [part 3, ERP moving online](/blog/history-of-erp-3-erp-moves-online).
