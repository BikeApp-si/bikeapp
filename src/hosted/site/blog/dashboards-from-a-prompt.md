date: 2026-12-19
series: feature

# Dashboards from a prompt: describe it, check it, and every number is worked out by Bike

A dashboard is the page an owner opens every morning: a few numbers, a couple of charts, the list of things that need a look. Building one usually means a tool of its own, a person who knows it, and an afternoon. In Bike, an admin describes the dashboard in words, sees a preview, and clicks Save. The AI proposes the tiles; Bike checks every one, and works out every number itself, for each person who opens it, with that person's own access.

## Describe what you want to see

Dashboards have their own page in Bike's sidebar. An admin clicks New dashboard and types what they want, the way they would ask a colleague to put it together:

> A sales dashboard: open orders and their value, what we ordered this month against last, open orders by status, sales by salesperson, and the biggest open orders.

Then Propose a dashboard. While Bike works on it, the page says so.

![New dashboard: describe it in words, then Propose a dashboard](app-dashboard-new.jpg "A real screenshot of Bike, from Malabar Hardware Distributors, a made-up company.")

## What the AI proposes, and what it doesn't

The AI's job is narrow. It answers with a title and a set of tiles, and each tile holds a question about your data written in Bike's own report form: which app and sheet, which filters, how to group and what to add up. It is not code, and it is not an answer.

The AI is told how your apps are set up, their sheets, columns and steps, and how many rows each holds. It never sees the rows themselves, and it never writes a number.

A dashboard can hold up to 12 tiles, of five kinds:

- **A number:** open orders, money owed, deals won this month. It can sit beside a second number, such as a target, or last month, with words like "up 21%".
- **Bars:** groups compared, such as orders by status or spend by team.
- **A line:** something over time, month by month.
- **A small table:** a few rows, filtered and sorted, such as the five biggest open orders; at most 10 rows.
- **A summary:** a few sentences about the other tiles, written only when a person asks for it.

## Bike checks every tile

Before you see anything, Bike checks each tile's question against your apps as you, the admin, can see them. A tile that names a column that doesn't exist, groups a number in a way that can't work, or reads an app you can't see is refused, and the reasons are sent back to the AI once to fix. If it still doesn't pass, nothing is saved.

What passes is shown as a preview, with a line that says so: nothing is saved until you click Save. Under it, Who sees it: Everyone, or Only its maker. A new dashboard starts with only its maker, so nobody sees a half-finished one by accident. When it reads right, the admin clicks Save, and Bike checks it all again.

![How a dashboard is made: you describe it, the AI proposes tiles, Bike checks every query, and each viewer gets numbers worked out with their own access](blog-dashboards-computed.png "How Bike works, as this post tells it.")

## Every number is worked out by Bike, for whoever is looking

Here is what makes a Bike dashboard different from a picture of last week's numbers. The dashboard stores the questions, not the answers. Each time someone opens it, Bike runs every tile's question again, from the rows as they are now, with the access of the person looking.

Malabar Hardware Distributors, a made-up wholesaler in Kochi that we keep in Bike as a test company, has a Sales dashboard shared with everyone. When Anil, the owner, opened it on December 10, it showed 5 open orders worth ₹1,71,500, ₹2,35,100 ordered this month against ₹1,93,800 last month, up 21%, the open orders by status, sales by salesperson, and the five biggest open orders.

![Malabar's Sales dashboard: open orders, their value, ordered this month against last, open orders by status, sales by salesperson and the biggest open orders](app-trading-dashboard.jpg "A real screenshot of Bike, from Malabar Hardware Distributors, a made-up company.")

When Suresh, one of its salespeople, opens the same dashboard, he sees his numbers. He may only see his own orders, so every tile counts only those: his open orders, his value, his bar. Nothing on the dashboard shows him a total he couldn't add up himself from rows he may see. A tile over an app someone can't see at all says "Nothing here you can see."

This is the same rule as Bike's reports: no number on a dashboard comes from an AI, and none comes from rows the viewer may not see.

## The summary, only when you ask

A summary tile is the one place the AI writes words about your numbers, and only when a person clicks Refresh summary. It is given the numbers Bike already worked out for that person, and Bike checks every number in what it writes against the tiles. The summary is kept for that person alone, with when it was written.

If the AI is down, the summary says it waits until the AI is back, and every number above it is still up to date. Opening a dashboard never calls the AI.

## Changing a dashboard

An admin clicks Change, and describes what should be different:

> Add a tile of orders cancelled this month, and drop the summary.

Bike proposes the new version, checks it, and shows the preview again. Admins can also rename a dashboard or delete it. A deleted dashboard can be brought back with Undo, and it is never really removed, only marked.

Every saved version is kept. Under Earlier versions, each one is listed with who saved it and when, and Go back to this version makes those tiles the newest version again, so nothing is lost by going back. Saving, renaming, deleting and going back are all on the Audit log.

## Who can do what

- **Everyone** can open the dashboards shared with everyone, and their own.
- **Admins** make, change, rename and delete dashboards.
- **Only the maker** can keep a dashboard to themselves.

An admin's own AI can start a dashboard too, through MCP: Bike makes the proposal and opens its preview, and it is saved only when the admin clicks Save. Nothing is live until a person clicks.

## What it isn't

Dashboards in Bike are made by describing them. There is no canvas to drag tiles around on or resize. The numbers are worked out when the page opens; reload it to see them again. And dashboards aren't emailed on a schedule: for a figure every Monday, save a report and have it emailed. The post on [reports](/blog/reports-ask-about-your-data-in-words) covers that.

## Why it's built this way

**Numbers you can trust.** Every figure comes from Bike adding up your rows, never from a model's guess.

**One dashboard, everyone's own numbers.** A company can share one Sales dashboard, and each person sees it over the rows they may see.

**Small bills.** The AI is used once, to propose the tiles. Opening a dashboard a thousand times uses no AI at all.

**Nothing lost.** Every version is kept, and a deleted dashboard comes back.

## Try it

Describe the page you'd want to open every morning, in one sentence. Read the preview, click Save, and open it again as someone with less access. The [Reports page](/product/reports) has more on how Bike works out numbers.
