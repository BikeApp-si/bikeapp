date: 2026-12-14
series: feature

# Reports: ask about your data in words, and Bike works out every number

Most reports in a small company start as a question someone asks out loud. How much did we spend by cost centre this quarter? Which contracts renew before March? In Bike, an admin asks that question in words and gets a table and a chart, with how it was worked out. The AI writes the question as a query; Bike checks it and works out every number, using only what the person asking may see.

## Ask the way you'd ask a colleague

Reports start on Home, in the same box where admins describe new apps: "What should Bike run for you next?" Type a question about your data.

> Income against expenses by month this year.

Bike answers in the chat with a table and a bar or line chart, and says how the answer was worked out. If the data can't answer the question, Bike says so plainly rather than guessing. Ask for profit by product in a company that doesn't record costs by product, and the honest answer is that the data doesn't hold it, not a confident made-up number.

![Home: ask about your data or describe what you need, with Do it yourself for the everyday jobs](app-home.jpg)

## Change it by replying

The first answer is rarely the last one. Reply to change it, in words:

- "Only the Austin office."
- "By quarter instead."
- "Leave out the ones still in Draft."

Each reply changes the report, in the same chat. Questions like burn and runway, or a monthly summary, are reports too: you don't need to build a dashboard to see them.

"This year" means your company's financial year. Settings holds the month your financial year starts, and reports and filters use it, along with how your company writes numbers and dates.

## Keep it, share it, run it again

Once a report reads right, there are several things you can do with it:

- **Download it** as CSV or PDF, for a board pack, an investor update or your accountant.
- **Run again** later. The new answer appears beside the first, so you see what changed since you last asked.
- **Save it.** Saved reports live on the Reports page.
- **Have it emailed.** A saved report can be sent to you as a PDF every day, every week on a weekday, or every month on a day, at 07:00 in your company's time zone, run with your access.
- **Find it again.** Search your Chats by their words to find a report you asked for weeks ago.

## Computed, never generated

This is the heart of how reports work in Bike, and the reason you can trust the numbers.

When you ask a question, the AI doesn't answer it. Its job is narrower: it turns your words into a query in Bike's own terms, which sheet, which columns, which filters, how to group and add up. That query is a precise instruction, not an answer.

Bike then checks the query. Every name in it is checked against your apps; anything that doesn't exist is refused. Then Bike runs it and adds up the numbers itself, from your rows, the same way every time. Ask the same query of the same data twice and you get the same numbers.

No number in a Bike report comes from an AI. A language model can write a fluent sentence with a wrong figure in it, and in a report that is the one thing you can't afford. So the model writes the question and the words around the answer, and Bike works out every figure.

![How a report is worked out: you ask, the AI writes a query, Bike checks it, and Bike adds up every figure from your rows](blog-reports-computed.png "How Bike works, as this post tells it.")

## Only what the asker may see

A report runs with the access of the person asking. If someone may see only their team's expense claims, a report they run counts only their team's expense claims. There is no way to ask a cleverer question and see rows you aren't allowed to see, because the report never reads them: access is checked by Bike, and again by the database, on every read.

The same holds for reports emailed on a schedule. Each one goes to the admin who saved it and runs with that admin's access.

## What the AI sees

To turn your question into a query, the AI is sent how your apps are set up: their sheets, questions and steps. To word the answer, it gets the result table, not the rows behind it. Your contracts, your salaries and your customers' notes stay in Bike. The AI sees the result it is describing, and nothing more.

## Reports and the books

If your company keeps its books in Bike's Accounts, the statements (trial balance, profit and loss, balance sheet) are already worked out by Bike from posted entries, with no AI involved. Reports are for the questions that cut across your apps, such as spend by cost centre against budget, or deals won by owner this quarter.

## What it isn't

Reports in Bike are answers to questions. Dashboards, a page of tiles each worked out the same way, are made separately, also from a description. If you want a figure every Monday, save the report and have it emailed. Reports are also for admins: they are asked in Home's chat, which is where admins build and ask.

## Why it's built this way

**Numbers you can trust.** Every figure comes from Bike adding up your rows, never from a model's guess.

**Access that holds.** A report can't show a row the person asking may not see.

**Small bills.** The AI writes the query and words the answer. The adding up, which is the part that has to be right, is Bike's own work.

**Plain words both ways.** You ask in words, and the answer says how it was worked out, so you can check it rather than trust it.

AI proposes, Bike checks. In reports, that means the AI proposes the question and Bike works out the answer.

## A few questions to start with

If you're not sure what to ask first, these kinds of question tend to replace a spreadsheet someone updates by hand:

- Spend by cost centre this quarter against budget
- Contracts that renew in the next 90 days, by owner
- Time off taken by team this year
- Deals won and lost by month

Each one is one sentence. Reply to narrow it, save the ones you want again, and have the one you check every week emailed to you.

## Try it

Ask Home one question you currently answer with a spreadsheet, then reply to change it, and download it as a PDF. The [Reports page](/product/reports) has more detail, and the [docs on Reports and Chats](/docs/reports-and-chats) walk through it.
