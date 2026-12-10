date: 2026-12-22
series: stack

# The stack behind Bike, part 5: testing with Vitest and Playwright, and the first Bike as referee

A business system has to be boring in one way above all: the same input gives the same result, every time. An invoice adds up the same today as last month. A rule that moved a row yesterday moves it today. Someone who couldn't see a row last week still can't. When we rebuilt Bike from zero this month, the hardest question wasn't how to write the new code, but how to know it behaves exactly like the old one. This fifth part of our series on how Bike is built is about testing: what we test, with which tools, and how the first Bike became the referee for Bike 2.

## Where part 4 left off

[Part 4](/blog/stack-4-jobs-schedules-and-live-updates-on-postgres) covered the work nobody clicks: jobs, schedules, emails and live updates, all on PostgreSQL. Each of those, like everything else in Bike, is tested the ways this post describes.

## Two tools

**Vitest** runs the fast tests: the kernel, the rules, the app file, the books, the AI's prompts and checks, the pages drawn on the server. Most of them talk to a real PostgreSQL database, not a pretend one, because row security, real tables and transactions are exactly the things that have to be right..

**Playwright** runs whole flows in a real browser: sign in with an email code, build an app from words, change it in Customize, drag a card on a board, approve an expense, post an invoice. It clicks what a person clicks and reads what a person reads. The screenshots in this blog's industry posts are taken by Playwright too, from test companies set up in code.

On December 10, 2026, Bike 2 had 240 files of Vitest tests and 69 files of Playwright flows.

![Bike 2’s tests on Dec 10, 2026: 240 Vitest files, 69 Playwright flow files, 63 recordings replayed, and 1,458 of the first Bike’s 1,744 rules kept](blog-stack-5-counts.png "Bike’s own stack, as counted for this post.")

## Tests before code

Bike 2 was written test first. Before writing any part, we wrote down what it must do, as tests, and only then wrote the code that passes them.

Most of those tests weren't new. The first Bike had been built over months, with a test for nearly every behaviour: that an expense over a limit waits for approval, that a loop between rules is refused when saved, that a closed month stays closed. We listed every one of them, 1,744 in all, in a single catalogue. A behaviour counts as carried over to Bike 2 only when its test, ported to Bike 2, passes. On December 10, 1,458 were. Most of the rest are for parts not yet rebuilt; any behaviour we changed on purpose, or put off, is marked as such, with a reason.

## The first Bike as referee

A ported test checks what someone thought to test. To catch what nobody thought of, we used the first Bike itself as a referee.

While the first Bike's own tests ran, a recorder wrote down every change they made, with what went in and what came out. Bike 2 then makes those same changes again, through its own single door, and compares. Same input, same result. On December 10, 63 of these recordings were replayed. Every difference is either fixed or listed, with its reason, such as a change that moves data, which Bike 2 builds in a later step. A listed difference that no longer differs is taken off the list, so the list only shrinks.

The same goes for the apps themselves. The first Bike's real app files, from our test companies and the ready app sets, are kept as a fixed set, and Bike 2 must read and run every one of them unchanged.

![The first Bike as referee: its tests recorded every change, Bike 2 makes the same changes through its own door, and any difference is fixed or listed](blog-stack-5-referee.png "Bike’s own stack.")

## Testing the AI without calling it

Bike uses AI to propose apps, changes, reports and dashboards, and to read email replies. Calling a real model in every test would be slow, cost money, and give a slightly different answer each time.

So each answer the AI gave while a test was written is recorded, and kept beside the code. The tests replay the recording instead of calling the model, and the request must match the recording exactly, or the test fails and says so. There were 264 recorded answers on December 10. The tests then check what Bike does with an answer: that it checks every proposal against the apps, refuses what doesn't fit, and never lets an answer write to the data directly.

Some recordings are bad on purpose: answers with planted instructions, numbers the AI made up, or changes to apps the person can't see. Bike must refuse every one.

## Trying to break in

A good share of the tests are about who may see and do what, and many of them try the wrong thing on purpose: reading another company's rows, opening an admin page as someone who isn't, calling a part of a page directly, sending an email reply from the wrong address, an agent going past its limit. Each must be refused, and most are checked twice, by Bike and by the database's row security, the way [part 2](/blog/stack-2-postgresql-real-tables-and-row-security) described.

Other checks guard the code itself. One test makes sure every part of a page has its page's access. Another makes sure no file in the open-source part of Bike reaches into the private, hosted part. A third checks that every picture on this site is sharp enough.

## Fast at any size, measured

Bike promises every everyday action in under a tenth of a second, so we measure it. A separate script fills a sheet with 10 million rows and times each everyday action, as a person under row security: open the table, scroll, sort, filter, group, open a record, change a cell. On December 9, it timed 42 of them, and every one came in under 100 ms. It isn't part of the everyday test run, because filling 10 million rows takes a while.

## On every change

Every change to Bike 2 runs the type checker and the full Vitest suite before it can be merged: more than 1,500 automated tests. A change that breaks one is fixed before it goes in, not after.

## The honest trade-offs

- **Real databases are slower than fakes.** The full suite takes minutes, not seconds. We pay that for tests that check what really runs.
- **Recordings get old.** When a prompt changes, its answers have to be recorded again, against a real model.
- **Not everything is carried over yet.** 286 of the first Bike's behaviours weren't marked carried over on December 10: most because their part isn't rebuilt yet, and 32 changed on purpose or put off, each with its reason. The catalogue says which.

## The end of the series, for now

That's five parts on how Bike is built: one Node service drawing pages on the server, PostgreSQL with real tables and row security, HTMX and Alpine for what moves, jobs and schedules on the database alone, and tests with the first Bike as referee. For how a change travels from a person's words to the database, see [How it works](/how-it-works), and for how each company's data is kept apart, the [Security page](/security).
