date: 2026-12-12
series: history

# The history of ERP, part 3: ERP moves online (2000s–2010s)

After Y2K, ERP left the server room. This third part of our series covers the twenty years in which business software moved onto the web and into the cloud, small companies got accounting software of their own, the big vendors bought each other, and much of the real work drifted into single-purpose tools and spreadsheets. It ends with open-source ERP, the other path that opened in the same years.

## Where part 2 left off

In [part 2](/blog/history-of-erp-2-mrp-ii-and-the-birth-of-erp) we saw MRP grow into MRP II and then ERP: one system and one database for the whole company, sold by SAP, Oracle, PeopleSoft, J.D. Edwards, Baan and others, installed on a company's own servers through long and costly projects. The rush to beat the year 2000 had just ended, and many large companies had a new ERP.

What most of them didn't have was an easy way to reach it from outside the office, and what most smaller companies didn't have was an ERP at all.

## The browser becomes the screen

Through the late 1990s, the web browser went from a way to read pages to a way to use software. For ERP vendors, that meant the screens no longer had to be installed on every PC. A person could open the company's system from any computer with a browser, and the vendors spent the early 2000s rebuilding their screens for the web.

At first the software itself still ran where it always had: on the company's own servers, looked after by its own IT team, upgraded in projects of their own. The browser changed how people reached ERP, not who ran it.

![ERP moves online, 1992 to 2016](blog-history-3-timeline.png "The dates in this post.")

## Software as a service

The bigger change was in who ran the software. In the "software as a service" model, often shortened to SaaS, the vendor runs one system on its own servers for many customers, and each customer pays a subscription and signs in through the browser. There is nothing to install, and upgrades arrive for everyone at once.

Salesforce, founded in 1999, did much to make the model familiar with its customer relationship software. For ERP, the best-known early example is **NetSuite**. It was founded in 1998, first as NetLedger, by Evan Goldberg, with backing from Oracle's founder Larry Ellison, and it offered accounting and then a wider ERP that ran entirely online. NetSuite went public in 2007 and was bought by Oracle in 2016.

SaaS ERP suited mid-sized companies that wanted a full system without an IT department to run it. It also changed the economics: instead of a large licence up front and a project to install it, a company paid every month, and could start smaller.

## Accounting for small companies

Below ERP, a different market grew: accounting software for small companies, often the first business system a company ever buys.

- **QuickBooks**, from the American company Intuit, appeared in 1992 as desktop software and became the default for many small American businesses. An online version followed in the early 2000s.
- **Tally**, from Tally Solutions in Bangalore, founded in the mid 1980s, became the accounting software of a great many Indian businesses and their accountants, and grew with India's own tax rules.
- **Xero**, founded in Wellington, New Zealand, in 2006, was built for the browser from the start and grew quickly among small businesses and their accountants in New Zealand, Australia and the UK.
- **Zoho**, from Chennai, which had begun in 1996 as AdventNet, built a wide family of online business apps through the 2000s and 2010s, accounting among them in Zoho Books.

These products kept the books, sent invoices and handled tax, often very well. Most were not ERP in the full sense: stock, projects, approvals and the rest of how a company worked lived somewhere else. For many small companies, the accounting package was the only system that held real records. Everything else went into spreadsheets.

## The big vendors buy each other

At the top of the market, the 2000s were a decade of consolidation.

PeopleSoft bought J.D. Edwards in 2003. Within days of that deal being announced, Oracle launched a hostile bid for PeopleSoft itself. After a long fight in public and in court, Oracle completed the purchase in early 2005, gaining both PeopleSoft and J.D. Edwards. It went on to buy Siebel, the customer relationship company, the same year.

Microsoft entered the market by acquisition. It bought Great Plains Software, an American accounting and ERP maker, in 2001, and the Danish company Navision in 2002. Their products became part of Microsoft Dynamics, as Dynamics GP and Dynamics NAV, alongside Dynamics AX, which came with Navision. NAV later became the basis of Dynamics 365 Business Central.

**Infor**, founded in 2002, grew almost entirely by buying other ERP makers. Among them were SSA Global, which by then owned Baan, in 2006, and Lawson in 2011.

SAP, for its part, reached down toward smaller companies, buying the Israeli company TopManage in 2002 and selling its product as SAP Business One.

For customers, consolidation meant fewer, larger vendors, and products that lived on under new owners, sometimes for many years, with the question of what would replace them always in the air.

![The big vendors buy each other: who bought whom, and when](blog-history-3-buyers.png "The purchases named in this post.")

## Point tools and the spreadsheet

At the same time, a different kind of software spread through companies of every size: tools that did one job well.

A sales team picked a customer relationship tool. Support picked a help desk. Projects went into a project tool, expenses into an expense app, hiring into an applicant tracker. Online shops ran on their own platforms. Each was quick to start with, sold by subscription, and chosen by the team that used it, often without asking anyone else.

Between them sat the spreadsheet. Excel had been on office computers since the late 1980s, and Google's online spreadsheet arrived in 2006. Whatever the tools didn't cover, and whatever needed numbers from two of them at once, ended up in a sheet: the price list, the leave tracker, the commissions, the month-end report.

This was, in a way, the opposite of ERP's promise. Instead of one record, a small company might have ten systems and fifty spreadsheets, joined by copy and paste, exports and the memory of the one person who knew where everything was. Each tool was easy. The whole was hard. Connecting tools with integration services helped, but every connection was one more thing to set up and keep working.

## Open-source ERP

One more path opened in these years: ERP whose code anyone may read, run and change, free of licence fees.

- **Odoo** began in Belgium in the mid 2000s as TinyERP, was renamed OpenERP, and took the name Odoo in 2014. It grew into a large set of apps, with a free community edition and a paid enterprise edition with more features and hosting.
- **ERPNext**, from Frappe in Mumbai, was released as open source around 2010, built on Frappe's own framework, and found many users among small and mid-sized companies in India and around the world.

Open source gave companies choices the big vendors didn't: run the system on your own server, read exactly how it works, change it, and leave whenever you like with all of your data. The trade-off was that someone still had to set it up, shape it to the company and keep it running. For a company without developers, that someone was usually a paid partner, and the projects could look a lot like the old ones, only smaller.

## What carried forward

Several ideas from these years shape Bike today.

**Nothing to install.** SaaS showed that a company shouldn't need an IT team to use business software. Bike runs in the browser, and a company can start free and build its first app the same day.

**Yours to take anywhere.** Open source showed the value of being able to leave. Bike's open-source edition runs the same on a company's own server, everything exports, and the [open source page](/open-source) and the [install guide](/docs/install) say exactly how.

**One record, without the project.** The point tools won because they were quick to start; the spreadsheets won because anyone could change them. ERP's one record lost to both on speed. Bike tries to keep the one record and the speed: an admin builds apps from how the team already works, from a write-up or the spreadsheets and exports it already has, and changes them later in plain words with Customize.

**Small companies deserve the whole picture.** For twenty years, a 20-person company often had good accounting and very little else joined up. Bike is built for companies of 10 to 50 people, with Accounts as one app among the rest, on the same record as sales, purchasing, people and approvals.

## Next in the series

Part 4 covers the 2020s: low-code tools, AI assistants added to existing ERPs, AI agents that need a system of record they can act in safely, and why "AI proposes, the system checks, people confirm" matters.
