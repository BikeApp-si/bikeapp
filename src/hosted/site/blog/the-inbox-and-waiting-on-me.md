date: 2026-12-16
series: feature

# The Inbox and Waiting on me: never wonder what's yours to do

In most companies, work waits in many places at once: an email thread, a chat message, a spreadsheet someone said they'd look at. In Bike, what waits on you is in one place. Each app shows a count of what waits on you beside its name, and the Inbox gathers all of it, with what you're waiting on from others and what others did to your rows. This post walks through how it works and why nothing gets lost.

## One question, answered everywhere

The question every person asks at the start of the day is simple: what is mine to do? Bike answers it in three places, and they always agree, because they read the same thing.

- **Beside each app.** In the sidebar, each app has a small count of the rows waiting on you. Open the app and the same rows are marked in its table.
- **In the Inbox.** Its To do tab lists everything waiting on you, grouped by app.
- **In your email.** On a morning when something waits on you, Bike sends one email listing it. On a morning when nothing does, it sends nothing.

The screenshots in this post come from Fernwood Labs, a test company with sample data that we use to show Bike. Lena, its part-time accountant, approves expenses. When she opens her Inbox, she sees 18 things to do, all in Spend, each one an expense waiting for her to approve or reject.

![Lena's Inbox: To do, with each expense waiting for her to approve or reject, and the rule that asked her](app-inbox-todo.jpg "A real screenshot of Bike, from Fernwood Labs, a made-up company.")

## What puts a row in To do

A row doesn't land in your To do because someone thinks you should look at it. It lands there for one of two plain reasons, both written in the app.

1. **A rule asked you.** An app's rules can say that a row waits on a person: "Submitted expenses wait on Lena to approve them", or "A confirmed order waits on Fathima to pack it". The person can be named, picked from a column on the row, or worked out, such as the manager of whoever asked for time off. The row waits until it leaves that step, the question is answered, or the person decides.
2. **The row is yours, and only you can move it on.** Some steps can be left only by the person the row is for. An expense that needs its receipt waits on the person who spent the money, not on finance.

Being allowed to move a row isn't enough to put it in your To do. An admin who can move every contract doesn't get every contract in their Inbox. And a row only shows if you may see it right now: if a rule asks someone about a row they can't see, Bike doesn't show it to them.

Each item says what is asked, in the rule's own words, such as "Approve or reject" or "Pack the order", and shows which step the row is at and which rule put it there. Click it, and the row opens.

## Waiting on others

The second tab turns the question around: what did I send that is now waiting on someone else?

Maya, one of Fernwood's engineers, asked for time off. Her request waits on her manager, Priya. Instead of asking Priya whether she has seen it, Maya opens Waiting on others and sees exactly that: who it waits on, what they're asked to do, the step, and since when.

![Maya's Waiting on others: her time-off request, waiting on Priya Nair to approve or decline, since Oct 20](app-inbox-others.jpg "A real screenshot of Bike, from Fernwood Labs, a made-up company.")

It saves the small, awkward follow-ups that fill a working week, and it means the person waiting always knows where their request stands.

## Updates: what others did to your rows

The third tab lists what other people, and rules, did to rows that concern you: rows you sent, rows that name you in a person column, and rows you were asked about. Newest first, read from Bike's record of every change, so it is never a summary someone wrote.

A blue dot marks what is new since you last looked, and opening the tab marks it seen. Your own changes aren't listed: you know what you did. Admins also see when a rule ran on a row without changing it, for example when it asked someone to approve.

![Lena's Updates: Maya created a Seattle trip expense, moved it to Submitted, and a rule asked Lena to approve it](app-inbox-updates.jpg "A real screenshot of Bike, from Fernwood Labs, a made-up company.")

## Agents and the books wait here too

Two other kinds of work wait in the Inbox, because both need a person.

**An agent's bigger changes.** When an AI agent works in Bike for a person, through MCP, it can make small changes on its own within its limits. Anything bigger, such as any delete, or more rows than its limit, isn't made. It waits in its person's Inbox under Agents, with Approve and Decline. An approved change is checked again when it is made. The post [Agents and approvals](/blog/agents-and-approvals) goes through it.

**Drafts in the books.** When an app's rule raises a draft invoice or bill in Accounts, for example when a purchase is received, the draft waits in the Inbox of everyone who may post: admins and accountants. A person checks it and posts it. A rule never posts, and neither does the AI.

## The morning email

The morning email reads exactly what your To do tab reads. From 07:00 in your company's time zone, Bike sends each person one email listing what waits on them, at most once a day, and only on days when something does. Each item opens the row in Bike.

Where email replies are switched on, you can also answer that email in your own words, such as "approve the first two", and Bike makes the changes with your access and replies with an Undo for each. Email replies get their own post tomorrow.

## No AI involved

Nothing in the Inbox is chosen, ranked or written by an AI. What waits on you is worked out by Bike from the apps' rules and steps, every time you look. That matters for three reasons:

- **It is exact.** A row is in your To do because a rule said so, and the rule is written in the app for any admin to read in Customize.
- **It never misses anything.** There is no model deciding what looks important. If something waits on you, it is listed.
- **It keeps working without AI.** The Inbox, the counts and the morning email keep going if the AI is down. The day runs without AI.

## Where the rules come from

Who waits on what is part of each app, so it changes the way anything else in an app changes. An admin opens the app's Customize tab and says what should be different:

> Purchases over $5,000 also wait on Wade after they are approved.

Bike shows the change in plain words, with a preview of the app as it will be, and nothing changes until the admin clicks Apply. From then on, those purchases appear in Wade’s To do, and the count beside Spend in his sidebar includes them.

## Try it

Ask for time off in Bike, then open Waiting on others and see who it waits on. Approve it as the manager, and watch it move from their To do into your Updates. The [Everyday work page](/product/everyday-work) has more on the tables, boards and forms around it.
