date: 2026-12-09
series: history

# The history of ERP, part 2: MRP II and the birth of ERP (1980s–1990s)

By 1980, factories could plan their materials by computer, but money, machines and people still lived in other systems. This second part of our series covers the two decades that joined them up: MRP II, the name "ERP" itself, the move from mainframes to client and server, and the large, costly projects that made ERP famous and feared in equal measure.

## Where part 1 left off

In [part 1](/blog/history-of-erp-1-from-ledgers-to-mrp) we followed the bill of materials onto the computer and saw it turn into Material Requirements Planning, MRP. MRP answered one question well: given what we must ship, what must we make or buy, and when?

But it answered it in a vacuum. An MRP plan could call for more work than the factory had machines or people to do. It knew nothing about cash. And once the plan was printed, it had no way of hearing that a supplier was late or a machine was down. Planners kept the real picture in their heads and in their own spreadsheets, and the plan drifted from the floor.

## Closing the loop

The first fix was to make MRP listen. "Closed-loop MRP", as it came to be called in the late 1970s, fed back what actually happened: orders released, parts received, jobs finished, machines idle. The next plan started from the truth, not from last week's hopes.

Closed-loop systems also added a check on capacity. Capacity requirements planning took the plan, worked out the hours it needed on each work centre, and compared them with the hours available. A plan the factory couldn't carry out showed up as overloaded weeks, before anyone promised a customer a date.

Above it all sat the master production schedule: the statement of what the company intended to build, week by week, which everything else was worked out from. Getting that schedule agreed between sales, production and finance became a discipline of its own.

![MRP II closed the loop: plan, do, feed back what really happened, then add the money](blog-history-2-loop.png "The ideas in this post, drawn by Bike.")

## MRP II: adding the money

The American consultant Oliver Wight was the loudest voice of this period. With colleagues such as George Plossl he had spent the 1970s teaching manufacturers MRP, through the professional society now known as ASCM (then APICS), in what became known as the "MRP crusade". Around 1980 he is generally credited with naming the next step: Manufacturing Resource Planning, written MRP II to show it was the successor, not a rival.

MRP II kept everything closed-loop MRP did and added two things.

- **Money.** The same plan that said what to make was turned into what it would cost and what it would bring in. Inventory, purchases and production were valued, so finance and operations read one set of numbers instead of arguing over two.
- **The whole business plan.** Sales forecasts, the production plan and the financial plan were tied together, so a change in one showed its effect on the others. A planner could ask "what if" and see the answer in units and in money.

Wight also argued that the software was the smaller half of the job. A company got the benefit only if people trusted the numbers and worked from the system rather than around it. He published a checklist of what a well-run MRP II company did, graded from A to D, which consultancies used for years. The point stuck: the same software could succeed in one company and fail in another, depending on the discipline of the people using it.

## A new name: ERP

Through the 1980s the scope kept widening. Systems that started in the factory took on the general ledger, payables and receivables, then purchasing, sales orders, distribution and, eventually, human resources and payroll. "Manufacturing" no longer described them, and many of the companies buying them didn't make anything.

The name that won was Enterprise Resource Planning. The research firm Gartner is often cited as coining "ERP" around 1990, in its reports on where MRP II was heading. The exact first use is hard to pin down, but by the mid 1990s the term was everywhere: one system, one database, covering the whole company, from the order to the cash.

## Client and server

The machines changed too. In the 1980s a company's system usually ran on a mainframe or a minicomputer, with people at terminals that showed green text. IBM's midrange AS/400, launched in 1988, became a common home for mid-sized companies' software.

Then came the personal computer on every desk, cheaper Unix servers, and relational databases such as Oracle's, which kept data in tables that any program could query. Software makers split their systems into parts: the screens ran on the PC (the "client"), the business logic and the database ran on servers. This was client–server computing, and in the early 1990s it promised friendlier screens, cheaper hardware and freedom from the mainframe.

## The big names

SAP had already sold a successful mainframe system, R/2, through the 1980s. In 1992 it released **SAP R/3**, built for client and server in three layers: the screens, the application, and the database. R/3 became the defining ERP of the decade, first in large companies in Europe and then around the world.

It had company:

- **Oracle**, which had built its business on the relational database, was selling its own financial and business applications by the end of the 1980s, and grew them into a full suite.
- **PeopleSoft**, founded in 1987 by Dave Duffield and Ken Morris, started with human resources software built for client and server, and added finance and more.
- **J.D. Edwards**, founded in Denver in 1977, was strong among mid-sized companies on the AS/400, and moved toward client and server later in the decade.
- **Baan**, founded in the Netherlands in 1978, was a leading name in manufacturing through the 1990s, before running into trouble at the end of the decade and being sold in 2000.

Others, such as Lawson, did well in particular industries. Together these companies are often remembered as the first generation of ERP vendors.

## Y2K

Many older systems stored years as two digits, to save what was then expensive memory and storage. To them, the year after 1999 was 1900. As the decade went on, companies faced a choice: find and fix every date in decades of home-grown code, or replace the systems altogether.

Many chose replacement. An ERP package that was already ready for the year 2000 looked safer than patching programs whose authors had long since left. The deadline could not move, so projects that might have waited were started in the late 1990s, and ERP vendors had some of their busiest years. When the date passed without disaster, sales slowed sharply in the years that followed, partly because so many companies had just bought.

![From MRP II to the year 2000](blog-history-2-timeline.png "The dates in this post.")

## Long, costly projects

ERP in the 1990s meant big projects. A package came with its own idea of how a business should run, sometimes called "best practice". A company could change its own ways to fit the software, or pay to change the software to fit its ways, and both were expensive. Large consulting firms built whole practices around implementations that could run for years.

The decade also had its cautionary tales. FoxMeyer, an American drug distributor that went bankrupt in 1996, is often cited as a company brought down in part by an ERP and warehouse automation project, although how much the software itself was to blame is still argued. Hershey's go-live in 1999, which ran into trouble shipping orders in the weeks before Halloween, is another example often taught in business schools.

The common lessons were not about code. Projects failed when the data was moved in dirty, when people weren't trained or didn't trust the new numbers, when too much changed on one day, or when the company tried to bend the package into the shape of its old processes. Wight's point from a decade earlier still held: software alone didn't make a company work better.

## What carried forward

Several ideas from these years shape Bike today.

**One record for the whole company.** ERP's central promise was one database that every department reads, so finance and operations argue about decisions, not about whose numbers are right. In Bike, every app shares one company, one set of people and one record, and apps pass work to each other through connections and rules, not copies.

**The loop closes by itself.** Closed-loop MRP mattered because the plan heard what really happened. In Bike, every change, from a person, an import or an agent, goes through the same door and is recorded on the Audit log, and rules run on it straight away. There is no nightly batch for the truth to wait for.

**Fit the software to the company, cheaply.** The decade's hardest trade was between changing your company to fit the package and paying to change the package. Bike tries to remove that trade: an admin describes how the team works, or what should change, in plain words, reads a preview of exactly what will change, and clicks Apply. You can read how that works in [How it works](/how-it-works).

**People and trust still decide.** Wight was right that a system only helps if people trust it. That is why, in Bike, the AI proposes, Bike checks, and a person confirms: nothing is live until someone who may say yes clicks, and every change can be traced and undone.

## Next in the series

Part 3 covers the 2000s and 2010s: ERP moving onto the web and into the cloud, accounting software for small companies, a wave of mergers among the big vendors, the rise of single-purpose tools and spreadsheets, and open-source ERP.
