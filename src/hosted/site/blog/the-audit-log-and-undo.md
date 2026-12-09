date: 2026-12-12
series: feature

# The Audit log and undo: every change on record, and every change can be put back

When something in a system looks wrong, the first question is always the same: who changed this, and when? In Bike, the answer is never a guess. Every change, from a person, a rule, an import, an email reply or an AI agent, is recorded as one change set: who made it, the way it came in, and every value before and after. The Audit log and Undo are two ways of looking at that record.

## One record of every change

Most systems keep a log beside the work: the work happens, and then a line is written somewhere, if someone remembered to write it. Bike works the other way round. A change set is not a note about the change; it is the change. When you click Save, Bike checks the change, applies it, runs the app's rules, and records it, all in one step. There is no path into your data that skips the record.

That one design choice is why the rest of this post is possible. The Audit log, Undo, the History tab on each row, the Monday email to admins, and the 90-day replay of a new rule are all read from the same change sets.

## What's recorded

The Audit log holds:

- Every row added, changed, moved to another step or deleted, with its values before and after
- Every rule that ran, and what it did
- Every new version of an app, with what changed in it
- Sign-ins, exports and report downloads

And for each change, the way it came in:

- **A screen.** Someone clicked in Bike.
- **An import.** Rows came in from a file.
- **A rule.** Bike did it by itself, because a rule said so.
- **An email reply.** Someone answered one of Bike's emails in words.
- **An agent's key.** An AI tool such as Claude Code made the change, through a key named for it.

So "who did this?" has an exact answer even when the answer is "nobody, directly". A row that moved to Renewal due on its own shows the rule that moved it. A row an AI agent changed shows the key's name.

![The Audit log for Customer contracts: rules that ran, imports and rows changed, each with who and when](app-audit.jpg)

## Who sees it

The Audit log is for admins. They see it as it was recorded, can filter it by person, and can download it as CSV for an accountant, an auditor, or their own spreadsheet.

Everyone else sees the part that is theirs to see: each row's History tab says what changed on that row, who changed it, and when. A salesperson can see who moved their deal; they can't read the company's whole log.

Admins also get an email every Monday at 07:00 with what changed last week in the apps they can see: rows added and moved, rules run, what stopped, and the rows waiting longest. It is a short way to notice what nobody mentioned.

## The record only grows

A log that can be edited is not much of a record. Bike's Audit log is append only, and that is enforced by the database itself, not just by Bike's screens: the database refuses to change or delete an Audit log entry, even when the request comes from Bike's own service. Nobody, including us, can quietly tidy the history.

## Undo: put a change back, safely

Mistakes happen. Someone moves the wrong contract to Ended, an import brings in a column of wrong dates, a rule does what it was told rather than what was meant. Every change in Bike can be undone.

The person who made a change, or an admin, can undo it from the Audit log, or from Bike's email about it. Changes made right in a table or a record also offer Undo on the spot.

Two things make undo safe rather than risky.

**An undo is a change too.** Undo doesn't erase the original change. It writes the change's opposite, as a new change set, with its own entry in the Audit log. So the record shows both: what happened, and that it was put back, by whom.

**Undo never overwrites later work.** Undo works only while every row is as that change left it. If someone has changed the row since, Bike won't undo the earlier change, because doing so would quietly throw away the newer work. Nothing done since is lost by undoing something earlier.

A deleted row isn't gone, either. Its values are kept with the change that deleted it, and Undo puts it back.

![How Undo stays safe: it writes the change’s opposite as a new change, only while nothing has changed since](blog-audit-undo.png "How Bike works, as this post tells it.")

## Agents and email replies, on the same record

Two ways of changing data are newer than clicking, and both go on the same record.

**Agents.** When Claude Code, or another AI tool connected with a key, changes a row, the change is recorded with the key's name and can be undone like any other. If you want to know what an agent did this week, filter the Audit log and read it. The [post on agents and approvals](/blog/agents-and-approvals) has more on how agents are held in place.

**Email replies.** Bike's emails can be answered in words, such as "approve the first two, push the third to Friday". Each change a reply makes is recorded as coming by email, and Bike's answer in the same thread lists each change with an Undo for it.

## Nothing is lost when an app changes, either

The same idea runs through changes to how an app works. Every version of an app is kept, and each new version is in the Audit log with what changed in it. When a change moves data, such as turning a typed customer name into a link to the Customers app, the old typed values are kept, read only, beside the new links, so anyone can check the move. The Ontology's past versions can be read or downloaded too.

## Why it matters for a small company

A 20-person company rarely has an internal auditor or an IT team. That is exactly why the record has to look after itself.

- **Arguments end quickly.** "I never changed that" is answered by reading the row's History.
- **Mistakes are cheap.** Undo puts back what went wrong without restoring a backup or retyping anything.
- **Letting AI help is safer.** An agent's every change is attributed to its key and can be undone, so trying it is low risk.
- **Your accountant gets a straight answer.** The log downloads as CSV, as recorded.

AI proposes, Bike checks, and a person confirms. The Audit log is how you check, afterwards, that it all happened the way it should.

## Try it

Change one value in a table, then open the Audit log and find it, with its before and after. Then undo it, and see the undo recorded too. The [Audit log page](/product/audit-log) has more detail, and the docs cover the [Audit log](/docs/audit-log) and [Undo](/docs/undo).
