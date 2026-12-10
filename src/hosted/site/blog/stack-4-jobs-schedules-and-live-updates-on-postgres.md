date: 2026-12-19
series: stack

# The stack behind Bike, part 4: jobs, schedules and live updates on PostgreSQL alone

A lot of what Bike does happens when nobody is clicking: a contract moves to Renewal due on its date, a repeating row is added every Monday, the morning email goes out at seven, an AI step runs after a change is saved, and every open page hears that a sheet changed. Most systems use a separate queue product for this, and often a separate scheduler too. Bike uses neither. This fourth part of our series on how Bike is built explains how jobs, schedules, email and live updates all run on the same PostgreSQL database as the data, and why.

## Where part 3 left off

[Part 3](/blog/stack-3-htmx-and-alpine-the-parts-that-move) covered the parts of a page that move: HTMX, Alpine, and the server-sent events that tell an open page which sheets changed. This part goes underneath: where those events come from, and how the work nobody clicks gets done.

## The problem with a separate queue

The usual design looks like this: a change is saved in the database, then a message is put on a queue, and a worker picks it up. It works, until the two disagree.

- The change is saved, then the program stops before the message is sent. The follow-up never happens.
- The message is sent, then the change fails and is rolled back. The follow-up happens for something that doesn't exist.
- The queue is down, or full, or was set up differently on one server. Now a company's emails depend on a second system.

For a business system, both mistakes are real: a reminder that never comes, or an email about an invoice that was never saved.

## One transaction: the change, its job, its email

Bike keeps the jobs in the database, in a small jobs table inside each company's own schema, beside its apps' tables. When a change needs follow-up work, such as an AI step to suggest a category, the job row is written in the same transaction as the change. Emails work the same way: an email a rule asks for is written to the company's outbox in that same transaction.

A transaction is all or nothing. So a job exists only if its change does, and an email is sent only for a change that was saved. There is nothing to keep in step.

## Waking the worker

PostgreSQL can send a notification to anyone listening, and it sends it only when the transaction that asked for it commits. Bike uses that to wake its worker: when a job is added, the database tells the worker straight away, after the change is safely saved. In case a notification is ever missed, the worker also looks every minute.

The worker takes the oldest waiting job, in a transaction of its own, and skips any job another worker already holds. So two workers, on one server or several, never run the same job twice. The job runs like a request, as the person it is for, and is marked done or failed.

A failed job isn't tried again by itself, again and again. Where it answers someone, its reply reads as stopped, with Try again, which queues a fresh one. A person decides.

![One transaction holds the change, its job and its emails; after it commits, Postgres wakes the worker, which runs the job and marks it done](blog-stack-4-outbox.png "Bike’s own stack.")

## The hourly tick, in each company's own time

Some work isn't set off by a change but by the clock: a contract's notice date, an expense report that repeats every month, the morning email. For these, Bike checks every company once an hour, in that company's own time zone, which an admin sets in Settings.

- **From 06:00,** rules that repeat add their rows for the day, then date rules run: "60 days before the notice date, move it to Renewal due".
- **From 07:00,** each person something waits on gets their morning email, admins get the Monday summary on Mondays, and scheduled reports are made.
- **Every minute,** the outbox sends what saved changes wrote to it.

![One company's morning in its own time zone: repeating and date rules from 06:00, morning emails and reports from 07:00, the outbox every minute](blog-stack-4-day.png "Bike’s own stack.")

All of it is safe to run twice. A date rule runs once per row and date. A repeating rule adds its rows once per date. A person gets one morning email a day. So a restart in the middle, or a second process, does no harm, and a day the server was down is caught up on the next tick rather than lost.

## The outbox

Emails are never sent from inside a change. They are written to the outbox with the change and sent every minute afterwards, so a slow mail service never slows down a click. An email the mail service refuses is kept and tried again. On your own server, if no mail service is set up yet, the outbox simply waits: nothing is lost, and it goes once one is set.

## Live updates from the same place

Part 3 described the message an open page gets when a sheet changes. It comes from here. When a change set commits, Bike asks PostgreSQL to announce it, with the company and the names of the sheets it changed, never the values. Each Bike process listens once and passes the news on to the open pages of that company, which ask again for their own parts, with their own access.

Because the announcement is sent only on commit, a page never redraws for a change that was rolled back.

## One process

The worker, the hourly tick and the outbox run in the same Node process as the pages, the kernel and MCP. On a small company's own server, Bike is one program and one database. A larger setup can run more than one process, and the claims and once-only rules above keep them from getting in each other's way.

## Why not a job library or a queue

The first Bike used pg-boss, a well-made job library that also keeps its jobs in PostgreSQL. For Bike 2 we went one step simpler: a small jobs table in each company's own schema, and the database's own notifications.

- **The company's data in one place.** A company's jobs, emails and history sit in its own schema, so they are backed up and moved with it, and nothing of one company's waits behind another's.
- **Nothing extra to run.** No queue server to install, watch or upgrade. If the database is up, the jobs are.
- **The day runs without AI.** Rules, reminders, repeats, emails and the books all run from the hourly tick and the database. The AI is only one kind of job, and if it is down, the rest keeps going.

## The honest trade-offs

- **The database does more.** Jobs, emails and notifications add work to PostgreSQL. For a company of 10 to 50 people that is small; it is a choice we'd revisit for a very large one.
- **Hourly, not to the second.** Date rules and morning emails run on the hour's check, not at an exact minute. A morning email can arrive a little after seven.
- **No automatic retries.** A failed job waits for a person's Try again. That is slower than retrying by itself, and it means nothing happens twice without someone seeing why.

## Next in the series

Part 5 covers how all this is tested: Vitest for the kernel and the rules, Playwright for whole flows in a browser, and the first Bike as the referee.
