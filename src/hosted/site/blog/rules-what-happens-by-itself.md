date: 2026-12-11
series: feature

# Rules: the work that happens by itself, tested on your past first

A lot of a small company's work is remembering. Remind the owner before a contract renews. Ask the manager when someone books time off. Add the office rent on the 1st. In Bike, those jobs are rules: written once in plain words, replayed over your last 90 days before they go live, and run by Bike itself, the same way every time.

## What sets a rule off

Every rule starts with "when". Bike has five kinds:

- **A row is added.** A new purchase request, a new candidate.
- **A row reaches a step.** A contract moves to Signed, a request to Approved.
- **A question changes.** The amount on a purchase goes up, an owner is changed.
- **A date comes.** 90 days before a contract's notice date, the day a probation period ends.
- **A schedule.** Every day, every week on a weekday, every month on a day, or every year on a date, at an hour if you like, from a start date until an end date if you like.

Scheduled rules can add rows by themselves. "Every month on the 1st, add the office rent" puts a new row in Spend each month, filled in by the rule, for the person it names.

## What a rule does

Then comes "do". A rule can:

- Start or update a row, in the same app or another one, such as an onboarding plan when a candidate is hired
- Move a row to a step
- Email the people it names
- Make a row wait on one person: until they approve or decline, or until a question is filled in or changed
- Ask the AI to suggest a value, which a person confirms before it counts
- In a company that keeps its books in Bike, raise a draft invoice or bill, which a person checks and posts

A wait ends when the person acts, or when the row reaches an end step such as Won or Lost, so nothing is left waiting on a deal that is already closed.

That last kind of rule is where apps meet the books. "When a purchase is received, raise a draft bill from its supplier for its total" puts a draft in the Inbox of whoever may post it. The rule raises the draft; it never posts.

![A draft bill raised by Spend's rule, waiting in the Inbox to be checked and posted](app-drafts.jpg)

## Write it in a sentence

Rules are added and changed in an app's Customize tab, by an admin, in words:

> 90 days before a contract's notice date, move it to Renewal due and remind its owner.

Bike writes the rule out in plain words in the preview of the app, so you read exactly what will happen and when. Changing a rule is the same: "remind the owner 90 days before the notice date instead of 60". A rule you want to pause can be turned off, kept as it is, and turned on again later.

## Replayed over the last 90 days before it goes live

This is the part we think matters most. A rule that sounds right can still surprise you: it fires more often than expected, or emails someone who shouldn't hear about it.

So before a new or changed rule is saved, Bike replays it, read only, over your last 90 days of real rows, and shows what it would have done: which rows it would have moved, who it would have emailed, which rows it would have added. The replay changes nothing. You read the result beside the rest of the preview, and only then does an admin click Apply.

A spending policy is a good example. Before "any purchase over the limit needs the finance head's approval" goes live, the replay shows which past purchases it would have stopped. If that list looks wrong, the rule is wrong, and you find out before it touches anything.

## Digests: one email in place of many

Rules that repeat every day can send a digest: one email to the people the rule names, listing the rows its condition holds for that day, with the columns you ask for.

> Every morning at 7, email Priya the open deals whose next action date is today or earlier, with company, stage and next action.

Each person in a digest sees only the rows they may see, and nobody gets an email on a day with no rows in it. A digest is often the better answer to "too many reminders": one list at 7:00 instead of a separate email for every deal.

Here is that kind of change, asked for from Claude Code and previewed in Customize: the per-deal reminder struck through, the daily digest in its place, waiting for Apply.

![The change Claude Code asked for, previewed in Customize: the old rule struck through, the digest in its place, and Apply](bike-customize-preview.jpg)

## Three levels, and no loops

Rules can set off other rules. A hire starts an onboarding plan; the onboarding plan's rule emails IT. That is useful, and it is also how systems get tangled. Bike keeps it in bounds with two limits.

- **At most three deep.** A rule can set off another, which can set off one more, and no further.
- **Loops refused.** A rule that would set itself off again, directly or through other apps, is refused when it is saved, with the reason in plain words.

Loops are caught when you save, not discovered at 3 a.m. when the same row has been updated a thousand times. An app holds a limited number of rules, which keeps each app readable.

## Same input, same result

Rules run in Bike's own engine, never by an AI deciding on the day. The AI's job is to turn your sentence into a precise rule, once, when you write it. After that, the rule runs the same way every time, for every row, at no AI cost.

That also means the day runs without AI. If the AI service is down, rules, reminders, approvals, digests and emails keep going. The only part that pauses is a rule that asks the AI to suggest a value: that suggestion is simply skipped, and the row goes on without it.

Every change a rule makes goes through the same door as a person's click: checked against the app, applied, and recorded. A rule can't put a value in a row that the app wouldn't accept from a person.

## Every rule that ran is on record

Every time a rule runs, the Audit log records it, with what it did and the values before and after. If a row moved to a step and nobody remembers moving it, the Audit log says which rule did, and when. Like any change, it can be undone by an admin.

Admins also get a Monday email of what changed last week in the apps they can see, including the rules that ran and anything that stopped.

## Company rules: one policy across every app

Some rules aren't about one app. Who approves spending over a limit touches purchases, bills and expense claims. Those are company rules, written once in the Company rules tab of the Ontology. Bike applies them across every app they touch, and each app's description shows the company rules that apply to it, so nobody has to remember to update five apps when the limit changes.

## Try it

Open an app, click Customize, and write one rule you currently keep in your head. Read the replay before you click Apply. The [Rules and replays page](/product/rules) has more detail, and the [docs on rules](/docs/rules) list everything a rule can do.
