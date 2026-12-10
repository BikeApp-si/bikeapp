date: 2026-12-21
series: feature

# Who sees what: everyone sees only their part, checked twice

A salesperson should see their own customers' orders, not the whole company's. A manager should see their team's time off, not everyone's salaries. An accountant needs the books; a warehouse lead doesn't. Every business system says it handles this. In Bike, who sees what is written into each app in plain words, an admin can read it and change it in Customize, and it is checked twice on every read and every write: once by Bike, and once more by the database underneath.

## Written into each app

Every app in Bike holds its own roles. A role says four things:

- **Who is in it:** named people, everyone in the company, or the person named in a column of the row, such as the salesperson on an order.
- **What they can do:** see, add, edit, delete, or move rows from one step to the next.
- **Which sheets** of the app it covers.
- **How far it reaches:** every row, only their own rows, or their team's.

Someone the roles don't name sees nothing of the app. It isn't even in their sidebar.

![What a role can reach: every row, only their own, their team’s, or nothing](blog-access-scopes.png "How Bike works, as this post tells it.")

"Their own" means the rows that name them: the expense they submitted, the order where they are the salesperson, the task they own. "Their team" means their own rows and those of everyone who reports to them, all the way down, from the reporting lines on the People page. So a manager sees the time off of their team, and the head of a department sees the whole department, without anyone keeping a list.

## You can read it

Each app's Customize tab shows who can see and do what, as a grid of roles and sheets, and the same as plain text. In Fernwood Labs, a test company with sample data that we use to show Bike, the Time off app lets everyone see and add their own requests, lets each manager see their team's and move them on from Submitted, and gives its two admins, Lena and Wade, every request. Under the grid, Bike says the same in sentences.

![Customize beside Time off: who can see and do what, role by role](app-customize-timeoff.jpg "A real screenshot of Bike, from Fernwood Labs, a made-up company.")

To change it, an admin says so in Customize, for example "Team leads can see their team's expenses but not approve them." Bike shows the change in the grid before anything is live, and nothing changes until the admin clicks Apply. Every version of the app, and so every version of who could see what, is kept.

## What it looks like for each person

Malabar Hardware Distributors is a made-up wholesaler in Kochi that we keep in Bike as a test company. Its owner, Anil, sees all ten orders in its Sales orders app. Suresh, a salesperson, opens the same sheet and sees five: the orders for his own customers, adding up to ₹2,16,300. His sidebar has no Accounts, because the books aren't his part.

![Suresh’s Orders: only the orders where he is the salesperson, and no Accounts in his sidebar](app-trading-suresh.jpg "A real screenshot of Bike, from Malabar Hardware Distributors, a made-up company.")

It is not a filter he can take off. There is no "show all" for him to click, and searching, grouping, exporting or opening a saved view someone else shared still only reaches his rows. Totals are added up from the rows he may see, so a sum never gives away a row he can't.

## Checked twice

Hiding rows on a screen is easy. What matters is what happens when someone asks another way: a report, an export, a link to a record, an agent, an email reply. Bike checks in two places, for all of them.

**Bike checks every read and write.** Every way into Bike, from a click on a page to an AI agent over MCP, goes through the same kernel, which works out what the person may do from the app's roles before it reads or writes a row. A write that isn't allowed is refused with the reason in plain words.

**The database checks again.** Each company's data sits in real tables in PostgreSQL, and every table has row security switched on and forced. When Bike reads for a person, the database itself is told who is asking, and it hands back only the rows that person may see. If Bike's own check ever had a mistake, the database would still not return the row.

![Two checks: the app says, Bike checks every read and write, Postgres checks again, and you see only your part](blog-access-locks.png "How Bike works, as this post tells it.")

## Admins, and what they don't get

Admins build and change apps, invite people and change settings. Being an admin does not, by itself, mean seeing every row: an admin sees an app's rows only through the app's roles, like anyone else. An app can give a role "every row" to its owners, and usually does, but it's written down where everyone can read it.

Some pages are for admins only, because they describe or change the whole company: Customize, the Audit log, the Ontology, Settings and practice copies. Bike refuses them to everyone else, including every part of them that loads on its own.

## The AI and agents see only their person's part

When someone asks Bike's AI something, for a report, a filter in words or a reply by email, it is given only what that person may see. A report's numbers are worked out by Bike from that person's rows, and a dashboard shared with everyone shows each viewer their own numbers.

An AI agent, such as Claude working over MCP, is set up in Bike as acting for a person, with its own key, and it gets that person's access, never more. It can be limited further, to some apps, or to reading only. By default it may make 300 calls an hour, and a change that deletes rows, or touches more than 10, waits for a person to approve it.

## Signing in

People sign in with a code sent to their email: 6 characters, good for 10 minutes, with 5 tries. A session lasts 30 days on that browser. Each company has its own address, and a session is for that company only.

## On record

Every change, by a person, a rule, an email reply or an agent, is on the Audit log: who, the way in, what changed, and when. Changes to who sees what are on it too, as new versions of the app.

## Why it's built this way

**Written once, in the app.** Who sees what lives in one place for each app, readable by an admin and changed in words, not spread across screens.

**One door.** Pages, reports, exports, email replies and agents all go through the same checks, so there's no side door.

**Two locks.** Bike's check and the database's check are separate, so one mistake isn't enough to show someone a row.

## Try it

Open an app's Customize tab and read who can see and do what. Then sign in as someone with less access, open the same sheet, and see their part. The [Security page](/security) has more on how Bike keeps each company's data apart.
