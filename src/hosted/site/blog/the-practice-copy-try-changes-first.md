date: 2026-12-22
series: feature

# The practice copy: try a change on a copy of your company first

Every change in Bike is shown before it's live: Customize previews the app as it will be, and nothing happens until an admin clicks Apply. But some changes are easier to judge by living with them for a day. What does the new approval step feel like for the person approving? Does the new rule send the emails you meant? For those, an admin can make a practice copy: a full copy of the company, with its real people, apps and rows, to try changes in, and throw away.

## What it is

A practice copy is a second company in Bike, made from yours in one click. It has its own address, your company's address with "-practice" on the end, and its own name, your company's name with "(practice)" after it. Everything you do in it stays in it. Nothing in it reaches your real company, and nothing in your real company changes it after it's made.

Practice copies are made on bikeapp.si, by admins.

## Making one

In Settings › Practice, Bike says what a practice copy is for: "A copy of Fernwood Labs to try changes in". Fernwood Labs is a test company with sample data that we use to show Bike. One click on Make a practice copy, and the copy is made and opened.

![Settings › Practice: a copy of Fernwood Labs to try changes in](app-practice.jpg "A real screenshot of Bike, from Fernwood Labs, a made-up company.")

You sign in to the copy as yourself. Its Settings say what it is, "A practice copy of Fernwood Labs", and the date it will be removed.

![The copy’s own Settings: a practice copy of Fernwood Labs, removed on Jan 8, 2027](app-practice-copy.jpg "A real screenshot of Bike, from Fernwood Labs, a made-up company.")

## What's copied, and what isn't

The copy has everything you'd need to try a change the way it would really work:

- **People,** with their roles and who reports to whom.
- **Apps,** with every version of each.
- **Rows,** with their notes, and what is waiting on whom.
- **Saved views and column settings,** so each person's tables look the same.
- **Company rules, the Ontology, dashboards and holidays.**
- **Uploaded files.**
- **The books,** if you keep Accounts in Bike.

Some things are left behind on purpose:

- **The Audit log.** The copy starts its own; your company's record stays your company's.
- **Chats and reports.** They belong to the conversations that made them.
- **Agents and their keys.** An agent connected to your company isn't let into the copy.
- **Emails waiting to go.** Nothing queued in your company is sent from the copy.

![What a practice copy takes and leaves behind](blog-practice-copied.png "How Bike works, as this post tells it.")

## No email goes out

The most important rule of a practice copy: it never emails anyone. Rules in the copy run as they would in your company, rows wait on people, and the morning email is worked out, but nothing is sent. So you can try a rule that tells the whole company about something, and nobody hears about it.

## Trying a change

In the copy, everything works as it does in your company. Open an app, click Customize, and say what should change:

> Expenses over $2,000 also wait on Wade after the team lead approves them.

Bike shows the change, and you click Apply, in the copy. Then try it as the people it affects would: add an expense over $2,000, approve it as the team lead, and see it wait on Wade. Look at the Inbox, the board, the Audit log, the dashboards. If it reads right, go back to your real company and make the same change there, where it again waits for your Apply.

A practice copy is also a safe place to learn Bike. A new admin can try Customize, a new rule, or a whole new app without any risk to the real company.

## How long it lasts

A practice copy lasts 30 days, and is then removed by itself: everything in it stops, and its address is free again. Your company's Settings list it while it's there, with the date it goes, and a link to open it.

![Your company’s Settings: Fernwood Labs (practice), until Jan 8, 2027, with Open](app-practice-listed.jpg "A real screenshot of Bike, from Fernwood Labs, a made-up company.")

To remove it sooner, open the copy's Settings and click Remove it now. Bike asks first, Keep it or Remove, and then removes it.

A practice copy can't make a practice copy of its own.

## What it isn't

A practice copy is for trying things, not a second place to work.

- **It doesn't sync.** Rows added in your company after the copy was made don't appear in it, and nothing done in the copy goes back. To start again from today, remove it and make a new one.
- **Changes aren't moved over.** A change tried in the copy is made again in your company, by an admin, through Customize, with its own preview.
- **It's on bikeapp.si.** On your own server, the open-source Bike doesn't make practice copies.

## Why it's built this way

**Real data, no risk.** A change is easiest to judge with your own people and rows, so the copy has them, and never sends a thing.

**Your record stays yours.** The copy starts its own Audit log, so what was tried there never mixes with what really happened.

**Nothing left lying around.** A copy goes after 30 days, so practice copies don't pile up or get mistaken for the real company.

## Try it

Make a practice copy, try the change you've been putting off, and see how it feels for the people it affects. Then make it for real. The post on [Customize](/blog/customize-change-an-app-in-plain-words) shows how a change is described and previewed.
