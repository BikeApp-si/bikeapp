date: 2026-12-16
series: history

# The history of ERP, part 5: India, from the bahi-khata to GST

The first four parts of this series followed ERP as it grew up in factories in the United States and Europe, moved online, and met AI. This part looks at one country where the story ran differently, and where many of Bike's customers keep their books: India. Small Indian businesses went from hand-kept ledgers to desktop accounting software almost in one step, and then a single tax reform, GST, made every one of them keep their records in a new way.

## Where part 4 left off

[Part 4](/blog/history-of-erp-4-the-ai-turn) ended with AI agents and the rule that matters most now: the AI proposes, the system checks, people confirm. That story was told mostly through the large vendors. But most of the world's companies are small, and for them the history of business software is mostly the history of their tax rules.

## The bahi-khata

For centuries, Indian merchants kept their accounts in the bahi-khata: bound ledger books, often in red cloth, written by hand in the trader's own script. A family business might keep several, for cash, for credit given and taken, and for each customer.

The books were more than a record of money. Credit between traders ran on trust, and the bahi-khata was the evidence of it. Many business families in western India still open their new books at Diwali, with a small ceremony, as the start of a new year of accounts.

The habits of the bahi-khata carried into software: every customer has an account, what they owe is the sum of what was given and paid, and the book is kept by someone who knows the business by heart.

## Tally and the desktop years

When personal computers arrived in Indian offices in the 1980s and 1990s, the accounting software most small businesses chose was Indian. Tally began in 1986, founded in Bangalore, now Bengaluru, by a father and son, Shyam Sunder Goenka and Bharat Goenka. It worked the way an Indian accountant already thought, in vouchers and ledgers, and it ran on modest computers.

Over the following decades Tally became the default in small and mid-sized Indian businesses, and knowing it became a job skill in its own right. Its versions followed the tax rules: when most states moved from sales tax to VAT in 2005, accounting software changed with them. Tally.ERP 9, released in 2009, added more of what larger companies needed. TallyPrime followed in 2020.

So where companies in part 3 moved from spreadsheets to the cloud, many Indian businesses moved from the bahi-khata to one desktop program, and stayed there. Their wider work, orders, stock, people, often stayed in registers, spreadsheets and phone calls.

## GST: one tax, new records

On July 1, 2017, India replaced a tangle of central and state taxes, including excise duty, service tax and state VAT, with the Goods and Services Tax, GST. It was one of the largest tax changes any country has made, and it changed what every registered business must record.

GST is charged on each sale, and the buyer can usually claim the tax it paid on its purchases as a credit. Which tax applies depends on where the sale is going, its place of supply:

- **Within a state**, the tax is split in two: central GST (CGST) and state GST (SGST), half each: at 18%, that is 9% and 9%.
- **Between states**, it is one integrated tax, IGST, at the full rate.

![The same ₹10,000 sale at 18%: within Kerala, CGST ₹900 and SGST ₹900; to another state, IGST ₹1,800](blog-history-5-gst.png "A worked example, made up for this post.")

Every registered business has a GSTIN, a 15-character tax number that begins with its state's code. Every invoice line carries an HSN code for goods or a SAC code for services. And every month, most businesses file returns built from those invoices: GSTR-1, the detail of their sales, and GSTR-3B, the summary of tax due and credit claimed.

The returns are filed online, on the GST Network's portal, and the credit a buyer claims is matched with what its suppliers reported. For the first time, a small trader's books had to agree, line by line, with other people's books.

## The rules kept coming

GST was the start of a run of changes that pushed record keeping further into software:

- **2016: UPI.** India's instant payment system made small digital payments ordinary. A receipt in a shop's books today is often a UPI reference, not cash.
- **2018: e-way bills.** Moving goods above a set value between places needs an electronic way bill generated before the truck leaves.
- **2020: e-invoices.** Large businesses began registering each business-to-business invoice with a government portal, which gives it a reference number. The turnover above which it applies was lowered step by step, to ₹5 crore by 2023.
- **2023: the audit trail rule.** From April 1, 2023, companies must use accounting software that records an audit trail of every change, which cannot be switched off.
- **2025: two main GST rates.** From September 22, 2025, most goods and services moved to two main rates, 5% and 18%, with a higher rate of 40% for a short list.

![India's books, 1986 to 2025: Tally's start, state VAT, Tally.ERP 9, UPI, GST, e-way bills, e-invoices, the audit trail rule and two main rates](blog-history-5-timeline.png "The dates in this post.")

The audit trail rule is worth pausing on. It says in law what good systems were already built to do: a record should show who changed what, and when, and the history should not be editable. It is the same idea as the ledger rule from part 1, that a posted entry is reversed, never rubbed out, now applied to every edit.

## What it meant for small companies

Put together, these changes asked small Indian businesses for something new: not just books that add up, but records that agree with their customers', suppliers' and the government's, every month, with a history nobody can quietly edit.

For a 20-person distributor that still runs orders on WhatsApp and stock in a register, that is a lot of typing into the accounting program at the end of each month, and a lot of chances for the two to disagree.

## Where Bike fits

Bike's Accounts is built with India as one of its first countries, beside the USA, and everywhere else in beta. We'll say what Bike does, and leave other products to describe themselves.

- **Tax as data.** India's GST is a pack of data in Bike, not code: the rates by date, the states and their codes, the GSTIN check, HSN and SAC codes, and TDS. Bike picks CGST and SGST, or IGST, from the place of supply.
- **Returns as figures.** Bike works out GSTR-3B's figures and GSTR-1's tables, as CSV and PDF, for you or your accountant to file. Bike files nothing for you.
- **An audit trail you can't switch off.** Every change, in Accounts and in every app, is a change set: who made it, how it came in, and every value before and after. The database refuses to edit or delete it.
- **The work and the books together.** An app's rule can raise a draft invoice when an order is delivered, and an accountant posts it. The order and the invoice come from the same record.

The post on [Bike's Accounts](/blog/accounts-books-whose-rules-never-bend) goes through the books in detail, and a walk-through of a trading company in Kerala running on Bike comes later this week.

## Read more

Next in this series: why ERP projects fail, from FoxMeyer to the 2020s, and what the failures teach.
