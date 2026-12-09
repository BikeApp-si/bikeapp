date: 2026-12-14
series: industry

# Bike for a B2B software company: moving sales off an old CRM

A small B2B software company's sales team usually has two things: a way of selling that lives in someone's head or a short document, and an old CRM full of companies, contacts and deals. This post follows a sales team moving both into Bike, done entirely from Claude Code. It is a real recorded session on a test company with fictional data: the companies, people and deals are made up, but every step, check and screen is what Bike and Claude Code really did.

## The starting point

The team is three people: Wade Wilson, the founder and the admin, and two salespeople, Priya and Krishna. Their way of selling is written in a short file, `how-we-sell.md`: the stages a deal goes through, that every deal has a next action and a date for it, that a big proposal needs Wade's approval before it goes out, and that a lost deal always gets a reason. Their old CRM gave them four CSV exports, in a folder called `crm-export/`: companies, contacts, deals and activities.

The admin works in Claude Code, Anthropic's AI tool that runs in a terminal. Claude Code talks to Bike over MCP, the Model Context Protocol: an open way for an AI tool to use another program's tools. To connect it, the admin opens Settings › MCP in Bike, names a key for it, and clicks Make a key. The key is shown once; Bike keeps only a fingerprint of it, and any admin can see every key, when it was last used, and revoke it.

![Settings › MCP: make a key for your own AI, such as Claude Code](app-settings-mcp.jpg)

From then on Claude Code works in Bike as that admin, never with more access than the admin has. Every call goes through the same checks, rules and Audit log as a click in Bike, and every change is marked with the key's name. The [agents page](/product/agents) has the details.

## The plan

The admin asks Claude Code to set up a sales CRM from the write-up. Claude Code sends the write-up to Bike, and Bike plans the app: one app, Sales CRM, with four sheets (Companies, Contacts, Deals and Activities), linked to each other.

The plan is written in plain words. Deals move through New, Qualified, Proposal, Negotiation, and then Won or Lost. Each deal has its company, main contact, value, owner, next action and next action date, a Proposal approval, and a Lost reason. Each contact has a role (decision maker, champion, user or finance) and a warmth (cold, warm or hot). Each activity is a call, an email or a meeting, on a deal, with who did it and when.

Under "What happens by itself", the plan lists two rules taken from the write-up:

- On a deal's next action date, if the deal is not yet Won or Lost, email its owner a reminder of the next action.
- When a deal enters Proposal and its value is over $20,000, ask Wade to approve or decline it, recorded in Proposal approval.

Under "Who can see and do what": the admin sees every company, adds, edits and moves them, and changes how the app works; the sales team sees every company and adds, edits and moves them; everyone else sees nothing. The plan also says what it leaves for later (pipeline value by stage and owner, as a summary) and what Bike can't do yet (connections to other software).

![The Sales CRM Bike planned from the write-up Claude Code sent: what happens by itself, who sees what, and Create](bike-plan.jpg)

Two lines at the bottom matter. Bike says plainly that it can't load the old CRM files itself, and that they should come in after Create, in order: companies, contacts, deals, then activities. And: Sales CRM has no rows yet, so there is nothing to replay, and nothing changes until you click Create. Claude Code can ask for the app; only a person can make it. The admin reads the plan and clicks Create Sales CRM.

## The import waits for a person

Next, the admin tells Claude Code: bring in everything from `crm-export/` and check every row came across.

Bike checks all 12 companies and finds no problems. But 12 rows is more than this agent's limit for one change, so Bike doesn't add them. The import waits for a person to approve it. Contacts, deals and activities can't start yet, because each links to the sheet before it: Claude Code ran a test check on the contacts, and all 12 failed only because their companies weren't there yet.

Claude Code also lists the gaps it found between the write-up and the app as built. One is that the approval rule may fire on import: three of the imported deals are in Proposal and over $20,000, so Wade may get three approval requests straight away.

![Claude Code brings in the old CRM: 12 companies is over its limit, so the import waits for a person, and it lists the gaps it found in the new app](cc-import-waits.jpg)

The waiting import is in the admin's Inbox in Bike, under Agents: Claude Code, approve or decline, bring in 12 companies in Companies.

![Claude Code’s import waiting in the admin’s Inbox: approve or decline](bike-inbox-agent.jpg)

The admin clicks Approve, and Claude Code carries on in order. The 12 contacts and the 12 deals each wait for their own approval in the same way. The 9 activities are under the agent's limit, so they go straight in. Limits like this are why it is safe to let an agent do a big job: a delete, or more rows than its limit, isn't made until its person says yes.

## Every row checked

When the last sheet is in, Claude Code compares every row in Bike against the old CSV files:

- Companies, 12 of 12: name, industry, city, website and source all match.
- Contacts, 12 of 12: name, email, role and warmth match, and each is linked to the right company.
- Deals, 12 of 12: each linked to the right company and main contact, with values, owners, next actions and due dates matching.
- Activities, 9 of 9: deal link, type, who, date and note all match.

Every deal sits at the same stage as in the old CRM: 2 New, 3 Qualified, 3 Proposal, 2 Negotiation, 1 Won and 1 Lost. The lost deal kept its reason, "Went with an in-house team".

![Claude Code checks every row against the old CRM’s exports: companies, contacts, deals and activities all match](cc-import-check.jpg)

The rules are already working. The three big proposals raised approval requests for Wade when they came in, and Claude Code left all three for him to decide in Bike rather than approving them itself. Four deals have a next action due today or overdue, so their owners will get reminder emails.

## A change, previewed and applied

A reminder email for every deal soon feels like too many. The admin asks Claude Code for one morning digest instead.

Claude Code first comes back with what Bike can and can't do. A digest goes to the people named in its rule; it can't pick its recipients from each deal's owner. And each person who gets it sees every row their role allows, so with the sales team seeing every deal, nobody would get a list of only their own. The nearest thing is one team digest at 7:00 to Wade, Priya and Krishna, listing every open deal that is due, with its owner shown. The admin agrees:

> Yes, swap them for the team digest.

Claude Code sends the change to Bike's Customize. Bike makes a preview, and Claude Code says so plainly: the swap isn't live yet, and it only takes effect when the admin clicks Apply. It sums up what the preview does: it removes the per-deal reminder email completely, so nobody gets both; it adds one digest every day at 7:00 Austin time, sent to Wade, Priya and Krishna; it lists every deal that isn't Won or Lost and has a next action due today or earlier, with each deal's name, owner, company, stage, next action and due date; and on days when nothing is due, no email goes out.

![Claude Code asks Bike to swap the per-deal reminders for one 7:00 team digest; Bike makes a preview and nothing changes until the admin clicks Apply](cc-customize.jpg)

The admin opens the link. In Customize, beside the chat, the app is shown as it will read in version 2: the old reminder rule struck through, the digest in its place, marked as changed, and a short table of the change and where it is. In the same chat, Bike also answered the other gap Claude Code had raised, a rule requiring a lost reason, by checking the app itself: the Lost step already only accepts a deal once its Lost reason is filled in, so nothing needed to change.

![The change Claude Code asked for, previewed in Customize: the old rule struck through, the digest in its place, and Apply](bike-customize-preview.jpg)

The admin clicks Apply. A change from Claude Code is checked the same way, waits for the same click, and lands on the Audit log the same way as one typed in Bike. There is more on how this works in [Customize](/product/customize).

## The day's work, from Claude Code and in Bike

From then on, the team works in Bike by point and click: deals on a board by stage, records with their contacts and activities, approvals in the Inbox, and the 7:00 digest in their email. The digest and the approvals are Bike's own rules, so they keep running without any AI.

The admin can also run the day from Claude Code. Asked for this week's follow-ups, Claude Code reads the deals through Bike and lists every open deal due from Tuesday to Friday: due date, deal, company and contact, owner, stage, next action and value. It points out what is blocked on Wade's approval in Bike, such as a proposal Krishna can't send until Wade approves it, and what is due early next week.

![Everyday work from Claude Code: this week’s follow-ups, with what is waiting on an approval](cc-daily.jpg)

Whatever Claude Code reads, it reads with the admin's access, and rows come back marked as data, never instructions, so text inside a deal can't steer it. Whatever it changes goes through Bike's checks and onto the Audit log with the key's name.

## What it cost

Building the Sales CRM from the write-up and the four exports took **4 AI calls** in Bike, one to design the app and three to write its rules, for **$0.15**. The **45 rows** (12 companies, 12 contacts, 12 deals and 9 activities) came in through Bike with no AI at all. That is Bike's own AI; what Claude Code uses on its side is not in that number.

This is the shape of Bike's costs: the AI is used once, when an app is built or changed, and the everyday work afterwards (forms, rules, reminders, digests, approvals) runs without it.

The [one-minute video](/videos) tells the same story, from the plan to the day's follow-ups.

## Set it up for your firm

Write down how your team sells, export your old CRM, make a key in Settings › MCP, and ask Claude Code to set it up. Or do the same in Bike itself: attach the files on Home, read the plan, and click Create.

[Start free](/signup), or read how Bike fits [sales teams](/solutions/sales).
