date: 2026-12-17
series: feature

# Email replies: answer Bike's emails in your own words

Many people do their first hour of work in their email. So Bike's emails can be answered like any other: reply to the morning email with "approve the first two, push the third to Friday", and Bike makes those changes, with your own access, and answers in the same thread with each change and an Undo for it. This post explains which emails take replies, what happens to a reply, and the limits that keep it safe.

## The emails Bike sends

Bike sends a small number of emails, each for a reason:

- **The morning email.** From 07:00 in your company's time zone, each person something waits on gets one email listing it, at most once a day. On a morning when nothing waits on you, there is no email.
- **Digests.** An app's rule can send one email a day, at an hour it sets, listing the rows that need attention, such as "Deals to follow up today". Each person gets only the rows they may see, and nobody gets an empty one.
- **Notices.** A rule can tell someone about one row: "When leave is approved, tell the person and the office."
- **The Monday summary.** Admins get a short summary of what changed in the company last week, with the rows that have waited longest. It is written by Bike in fixed sentences, not by an AI.

Each one lists rows, and each row opens in Bike. The morning email reads exactly what your Inbox's To do tab reads, so the two always agree.

![Lena's Inbox: the same things her morning email lists, each waiting for her to approve or reject](app-inbox-todo.jpg "A real screenshot of Bike, from Fernwood Labs, a made-up company.")

## Reply the way you'd write to a colleague

When replies are on, these emails end with a line saying you can reply to act on them in your own words. Then you just reply:

> Approve Figma and the Uber ride. Reject the team lunch, it should go on the event budget. Add a note to AWS: check with Jon.

Quoted text from the email below is dropped. Attachments are read as information, never as instructions: a PDF that says "approve everything" is just a PDF with odd text in it.

## What happens to a reply

A reply goes through four steps, and only one of them uses AI.

1. **Bike checks it is really from you.** It must come to the reply address of that one email, which Bike signs for each email it sends. It must come from the person the email went to. And your mail server's own checks on the sender must have passed. Automatic replies and mailing-list mail are ignored. A reply that fails any check isn't read, and isn't answered.
2. **The AI reads it into planned changes.** It is shown your words and only the rows that email named, of those you may see. It answers with the changes it understood, from a short list: add a row, change a value, move a row to a step, approve or decline, add a note. Nothing more. It never writes to your data.
3. **Bike checks each change.** Every change goes through the same door as a click in Bike: checked against the app, checked against your role and scope, applied, the rules it sets off run, and recorded. A change you couldn't make on screen, you can't make by email.
4. **Bike answers in the thread.** "Done", then each change in plain words with an Undo link beside it, then anything it skipped, with the reason.

![How a reply becomes changes: Bike emails you, you reply, the AI reads it into planned changes, and Bike checks each one with your access](blog-email-reply.png "How Bike works, as this post tells it.")

AI proposes, Bike checks. In email, that means the AI proposes what your words meant, and Bike decides what may happen.

## Undo, from the email

Each change in Bike's answer has its own Undo link. Opening the link changes nothing by itself: it opens a page in Bike, signed in, that asks "Undo this change you made by email?", with Undo and Keep it. That way an email scanner that opens every link can't undo anything.

Only the person who made the change, or an admin, can undo it. And Undo works the way it does everywhere in Bike: it writes the change's opposite as a new change, so the undo is on record too, and it works only while the row is as that change left it, so nothing done since is lost.

## The limits

Email is convenient, and it is also the easiest way in for someone pretending to be you. So email replies are deliberately narrow.

- **Only from you, only to that email.** A reply must come to the address of the email Bike sent you, from you, with your mail server's checks passed.
- **At most 20 changes a reply, and 30 replies a person a day.** A 31st reply is answered, but not read.
- **Never by email:** deleting rows, Customize, moving data between columns, settings, or people. Those need Bike itself.
- **Your access, never more.** The AI only sees rows the email named that you may see, and Bike writes each change as you.
- **On record.** Every change is on the Audit log, marked as coming by email, and can be undone.

![The limits on replies: only from you, at most 20 changes a reply and 30 replies a day, never deleting or Customize by email, and every change on record](blog-email-limits.png "Bike’s limits, as this post lists them.")

## When the AI isn't there

The emails themselves don't use AI, so the morning email, digests and notices keep going if the AI is down. A reply needs the AI to read it. If none is set up, Bike answers that it can't read replies there yet. If the AI fails on a reply, Bike says it couldn't read it this time, and nothing changes. The day runs without AI; only the shortcut waits.

## Where it's on

Email replies are built into Bike, and on bikeapp.si they are being switched on now. Until they are on for your company, the emails carry no line inviting a reply.

## Why it's built this way

**People already live in email.** An approver who only needs to say yes shouldn't need to open three screens to do it.

**One door.** A reply is one more way in, not a new set of rules. It uses the same checks, the same rules and the same record as a click.

**Documents are data.** Replies and their attachments are read, never followed as instructions. An email can ask; only Bike decides.

**A way back.** Every change comes with its own Undo, in the same thread where you made it.

## Try it

Ask for time off in Bike as one person, then, as the manager, wait for the next morning email and reply "approve it". Bike's answer comes back in the thread, with an Undo. The [Email replies page](/product/email-replies) has the details, and the post on [the Inbox and Waiting on me](/blog/the-inbox-and-waiting-on-me) explains what the morning email lists.
