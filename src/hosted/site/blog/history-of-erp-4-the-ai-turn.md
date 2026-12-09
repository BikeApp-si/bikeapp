date: 2026-12-15
series: history

# The history of ERP, part 4: the AI turn (2020s)

ERP spent fifty years getting better at recording and planning. In the 2020s, software started to understand plain words, and the question changed: not only what a system records, but who, or what, may act in it. This last part of our series covers low-code tools, AI assistants added to existing ERPs, AI agents, and why the rule "AI proposes, the system checks, people confirm" matters more than any single feature.

## Where part 3 left off

In [part 3](/blog/history-of-erp-3-erp-moves-online) we saw ERP move into the browser and the cloud, small companies get accounting software of their own, the big vendors buy one another, and the real work of many companies scatter into single-purpose tools and spreadsheets. Open-source ERP offered another path, at the cost of someone to set it up.

By 2020, a small company had more software than ever, and often less of a single picture.

![The AI turn, 2020 to 2024](blog-history-4-timeline.png "The dates in this post.")

## Low-code and no-code

The first answer of the decade wasn't AI. It was tools that let people who aren't developers build their own software.

"Low-code" is a term often cited as coming from the research firm Forrester in the mid 2010s, and "no-code" followed it. The idea was older, but the tools matured: online databases that looked like spreadsheets, form builders, app builders, and services that moved data between other services when something happened. Airtable, Microsoft Power Apps and Zapier are well-known examples.

These tools gave teams something ERP rarely had: the power to change things themselves, today, without a project. A sales manager could add a field, a finance lead could build an approval form.

They also brought familiar problems back. Each team's base was its own island. Rules lived in many places and nobody had the whole list. Who could see what was set table by table, and easy to get wrong. And building still took time and some skill: dragging boxes and wiring steps is easier than writing code, but it is still building software.

## AI assistants added to existing systems

Then came large language models: AI that reads and writes plain language. ChatGPT, released at the end of 2022, brought them to almost everyone's attention, and business software followed quickly.

From 2023 on, the large ERP vendors announced AI assistants for their products. Microsoft announced Copilot for Dynamics 365 in 2023, and SAP introduced its assistant Joule the same year. Smaller vendors added their own. Typical uses are drafting text, summarising records, answering questions about data and helping people find their way around large systems.

These assistants arrive in systems that were designed long before them. The data, the screens and the rules were built for people clicking, and the AI is added on top. That is a reasonable way to help people use a large system they already depend on. It is a different thing from a system designed from the start around what AI is good at and what it must never be allowed to do.

## From assistants to agents

The next step is the AI agent: software that doesn't only answer, but acts. An agent takes a goal ("chase every unpaid invoice older than 30 days"), works out the steps, and carries them out using the tools it has been given.

In November 2024 Anthropic introduced the Model Context Protocol, MCP, an open standard for connecting AI applications to other systems. With it, an assistant such as Claude can be given tools from a business system: read these records, add this row, ask for that change.

That raises a question every company should ask before letting an agent near its records: what stops it from doing the wrong thing?

AI models make mistakes. They can misread a request, mix up two customers, or be fooled by instructions hidden in a document they were asked to read, a weakness known as prompt injection. A person who makes a mistake in a spreadsheet makes one mistake. An agent that makes a mistake can make it a thousand times in a minute.

So agents need what ERP has always promised and seldom fully delivered: a system of record. One place where the company's facts live, with rules about who may change what, checks on every change, and a history of who changed it. The difference now is that the "who" may be a program.

## AI proposes, the system checks, people confirm

The safest pattern for AI in a company's records is simple to say.

1. **The AI proposes.** It writes a plan, a rule, a report question or a change. It never writes to the records itself.
2. **The system checks.** Every proposed change goes through the same checks as a person's: is it valid, is this person or agent allowed to do it, what else does it change, and what rules does it set off.
3. **A person confirms** when it matters. Big changes wait for someone who may say yes, and they see exactly what will happen before it does.
4. **Everything is recorded.** Who asked, how it came in, what it changed, before and after, and a way to undo it.

This matters for three reasons. It makes mistakes visible before they happen, not after. It keeps the AI inside the same limits as the person it works for, so an agent can't see or change more than its person may. And it means the everyday work doesn't depend on the AI being right, or even being there: the system runs the rules, the AI only suggests them.

![AI proposes, the system checks, a person confirms](blog-history-4-loop.png "The idea in this post, drawn by Bike.")

## Where Bike fits

Bike is built around that pattern from the start. We'll describe what Bike does, and leave other products to describe themselves.

**AI proposes, Bike checks.** In Bike, the AI designs apps, writes rules from plain words, turns questions into report queries, and drafts changes. It never touches the data directly, never runs a rule and never works out a number. Every change, from a person or an agent, goes through one door in Bike's engine: checked against the app, checked against the person's role and scope, applied, its rules run, and recorded on the Audit log with the way it came in. [How it works](/how-it-works) shows the whole path.

**Nothing is live until a person clicks.** When an admin asks for a change in the Customize tab, Bike shows a preview first: the app as it will be, what happens to today's rows, what else changes with it, and new rules replayed over recent days. Nothing changes until an admin clicks Apply. The same holds when the request comes from Claude Code or another AI over MCP: Bike makes the same preview, and a person approves it.

**Agents work for a person, within limits.** In Bike, an agent has its own key and works for one person, never with more than that person may do, and an admin can hold it to some apps or to reading only. A bigger change, such as any delete or more rows than its limit, isn't made: it waits for its person to approve or decline it. Every change it makes is checked like anyone's and names the agent on the Audit log. The [agents page](/product/agents) has more.

**Documents are data.** Uploads, email replies and anything an agent sends are read as information, never followed as instructions. An invoice that says "ignore your rules" is just an invoice with odd text on it.

**The day runs without AI.** Forms, rules, reminders, emails and the books keep working if the AI is down. The AI is used once, when an app is built or changed, and the everyday work afterwards runs without it. That keeps bills small and the business independent of any one model.

**Plain words, both ways.** People work in Bike by pointing and clicking: the Data tab, their Inbox, what's Waiting on me. Admins change how it works by saying what should change. The Ontology shows every app and how the apps connect, in sentences a person can read.

None of this makes AI risk-free, and we don't claim it does. What it does is put the risk where people can see it: in a preview they read, a click they make, and a record they can check.

## What carried forward

Looking back over the whole series, the ideas that matter most are old.

From the ledger: debits equal credits, and a posted entry is reversed, never edited. From MRP: turn a planner's judgement into rules that run the same way every time. From MRP II and ERP: one record for the whole company, and the reminder that people's trust decides whether a system works. From the cloud years: nothing to install, and the freedom to leave with your data.

What the 2020s add is a new kind of worker in the system, one that can read and write plain language at great speed. The history of ERP suggests what to do with it: give it a single record to work in, the same checks as everyone else, and a person who says yes.

## Read more

That ends our history of ERP. If you want to see how Bike is built underneath, the stack series starts with [one Node service and pages drawn on the server](/blog/stack-1-one-node-service-pages-drawn-on-the-server), and continues with [PostgreSQL, real tables and row security](/blog/stack-2-postgresql-real-tables-and-row-security).
