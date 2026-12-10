date: 2026-12-20
series: history

# The history of ERP, part 6: why ERP projects fail

ERP has a reputation, and it isn't for being easy. Every decade has its famous failures: projects that ran years late, cost several times their budget, stopped a company shipping, or were abandoned after hundreds of millions had been spent. This part of our series looks at a few of the best-known cases, from the 1990s to the 2020s, and at what they have in common. It is less a story about software than about how companies change the way they work.

## Where part 5 left off

[Part 5](/blog/history-of-erp-5-india-from-the-bahi-khata-to-gst) followed small Indian businesses from the bahi-khata to GST. Earlier, [part 2](/blog/history-of-erp-2-mrp-ii-and-the-birth-of-erp) told how ERP was born in the 1990s, and mentioned two failures from that decade. They are a good place to start.

## The 1990s: FoxMeyer and Hershey

**FoxMeyer**, then one of the largest drug distributors in the United States, began a large ERP and warehouse automation project in the mid-1990s. It went badly: orders were lost or shipped wrong, the new automated warehouse struggled, and the savings the company had counted on didn't come. FoxMeyer filed for bankruptcy in 1996. Its trustee later sued the software vendor and the consultants, and the case became a standard example in business schools, though how much of the collapse was the system and how much the company's own plans was argued over for years.

**Hershey** switched its order, planning and warehouse systems over at once in July 1999, ahead of its busiest season, Halloween. Orders went missing in the new systems, and the company could not get many sweets to shops in time. Hershey reported a large fall in sales that autumn. The lesson most often drawn is about timing: changing everything at once, just before the busiest months.

## The 2000s: Nike and a lawsuit

In 2001, **Nike** said problems with its new demand planning software, which decided how many of each shoe to make, had cost it sales: too many of some models, too few of others. Nike put the lost sales at around $100 million. The problems were blamed partly on the software and partly on how it was put in, too fast, and on data that wasn't ready for it.

In 2008, **Waste Management**, the American rubbish company, sued its ERP vendor over a revenue system project it said had failed, asking for around $100 million. The two sides settled in 2010. The case was followed closely because it put in public what usually stays private: what was promised in the sales process, and what was delivered.

## The 2010s: Lidl and Revlon

**Lidl**, the German supermarket chain, spent about seven years on a project to move its stock and ordering onto a new ERP system, before stopping it in 2018. Reports put what it had spent at around €500 million. One reason often given was that Lidl kept its stock figures at purchase prices, while the standard software expected selling prices, and adapting either side turned out to be a very large job.

**Revlon** put a new ERP system into one of its main factories in North Carolina in 2018. It disrupted the factory's shipping, cost the company sales, and in early 2019 Revlon told its investors in its annual filing that it had found weaknesses in its financial controls linked to the new system.

## The 2020s: a city council

In 2022 **Birmingham City Council**, in England, replaced an old finance and HR system with a new cloud ERP. The go-live went badly: for a long time the council couldn't produce reliable accounts, and the cost of fixing the system grew to many times what had been planned. The council's own reports set out what went wrong, among them too much changed to fit old ways of working and too little checked before the switch.

![Well-known ERP failures, 1996 to 2022](blog-history-6-timeline.png "The cases in this post.")

## What they have in common

Each case has its own details, and in most of them the blame was shared. But the same few patterns come up again and again.

1. **Everything at once.** A single go-live day for many processes, many sites or the whole company. When something goes wrong, everything goes wrong together, and there is no old system to fall back on.
2. **No real preview.** People saw demonstrations and test data, not their own work in the new system, until the day it went live.
3. **The data wasn't ready.** Old records were moved in with gaps and mismatches nobody had found, or quietly "fixed" in ways nobody could check.
4. **Bending the software, or the company, too far.** Either the system was customised until it was a new program nobody fully understood, or the company was asked to work in a way that didn't fit it.
5. **No way back.** Once live, a wrong setting or a bad import couldn't easily be undone.
6. **The people doing the work came last.** The people who would use it every day were trained late, or not listened to when they said something didn't fit.

None of this is new. Part 2 of this series noted the same lesson from the 1990s: a system works only when people trust it.

## What the failures teach

The fixes follow from the patterns. Change in small steps. Show people the change before it happens, with their own data. Check data as it moves, and refuse to guess. Fit the system to the company, but keep each change small and readable. Keep a way back.

![What the failures teach: small steps, see it first, data checked, a way back](blog-history-6-lessons.png "The lessons in this post, drawn by Bike.")

## Where Bike fits

We designed Bike with these failures in mind. We'll describe what Bike does, and not claim it makes failure impossible: a small company can still choose the wrong way to work.

- **Small steps.** An app is built, or changed, one at a time, in an afternoon, not over a year. A change to an app is a few sentences in Customize.
- **See it first.** Every change is previewed before it is live: the app as it will be, what happens to today's rows, and anything in other apps that changes with it under Also changes. Nothing is live until an admin clicks Apply.
- **Try it on a copy.** An admin can make a practice copy of the whole company, try a change there with real rows, and throw it away.
- **Data is never guessed.** A change that moves data is shown row by row first; if any row can't be matched, nothing moves, and the old values are kept, read only.
- **A way back.** Every version of every app is kept. Every change to every row is on the Audit log and can be undone.
- **The people doing the work first.** Everyday work is plain tables, boards and forms, and each person sees only their part.

The ERP failures of the last thirty years were rarely about a missing feature. They were about changes too big to see, check or undo. That is the part we tried hardest to get right.

## Read more

The next part of this series looks at ERP for the smallest companies, and why so many of them have never had any. For now, the post on [Customize](/blog/customize-change-an-app-in-plain-words) shows what a small, previewed change looks like.
