date: 2026-12-13
series: feature

# Accounts: books whose rules never bend, for India, the USA and everywhere else

Bike has its books built in. One ledger, with tax for India, the USA and everywhere else, where debits always equal credits, a posted entry is reversed and never edited, a closed month stays closed, and numbers have no gaps. Your apps raise draft invoices and bills; a person checks and posts each one. The AI never posts. Accounts is in beta, and this post explains what it does today.

## Why the books are different

Everything else in Bike is meant to change. Apps get new steps, new questions, new rules, every time the company learns something. The books are the opposite: their value comes from not changing. An entry posted in March should read the same in December, and a number on an invoice should never be reused.

So Accounts is built into Bike rather than built from words. It isn't an app, and it isn't changed in Customize. The AI can help set up a chart of accounts and say which app rows raise which drafts, but it never changes the books' rules, and it never posts anything.

## What's in it

- A chart of accounts set up for your country, changed as you need
- Sales invoices and purchase bills, each with its lines and its tax
- Receipts and payments that settle invoices and bills, and credit and debit notes
- Journals posted and reversed, never edited, with numbers that have no gaps
- The trial balance, profit and loss, and balance sheet
- Closing a month, and the year-end close

The chart of accounts opens with each account's balance, so the first screen already says where the money is.

![The chart of accounts with each account's balance](app-books-home.jpg)

## Four rules that never bend

**Debits equal credits.** Every journal balances, or it isn't posted.

**A posted entry is reversed, never edited.** If a posted invoice is wrong, you don't change it. You post its reversal and then the right entry, so the books show both the mistake and the correction. This isn't only a rule in Bike's screens: the database itself refuses to change a posted journal or its lines.

**A closed month stays closed.** When an accountant closes a month, nothing more can be posted into it. October's figures are October's figures.

**Numbers have no gaps.** An invoice's number is taken in the same step as its posting. A draft that is never posted never takes a number, so the sequence has no holes for anyone to ask about.

![Journals: every posted receipt, invoice, bill and payment, numbered without gaps](app-journals.jpg)

## Tax as data, a pack per country

Each country's tax is a pack of data, kept apart from the ledger. The ledger is the same everywhere; what changes is the tax.

**India.** GST invoices and bills, with CGST and SGST, or IGST, by place of supply. HSN and SAC codes, and checks on GSTIN numbers. Bills with input tax credit, and TDS deducted on bills by section. The GSTR-1 and GSTR-3B figures and a TDS summary, as CSV and PDF. The trial balance, profit and loss and balance sheet follow the Schedule III layout.

**The USA.** Sales tax by the customer's state, for the states where you collect it.

**Everywhere else.** A tax you set yourself, with its rate and its account.

One thing to be clear about: Bike files nothing for you. The GST and TDS figures are there for you to file by hand or through your accountant. More countries come one pack at a time.

![A tax invoice with CGST and SGST, its receipt and its PDF](app-invoice.jpg)

## Your apps raise the drafts, people post them

The books are most useful when they are connected to the work that creates the entries. In Bike, a rule in an app can raise a draft invoice or bill: a received purchase raises a draft bill from its supplier, a delivered order raises a draft invoice.

> When a purchase is received, raise a draft bill from its supplier for its total, to Office expenses, at 18% GST.

That is a rule written in an app's Customize tab, like any other. The draft it raises lands in the Inbox of the people who may post it. A person opens it, checks it, and posts it. The rule raises the draft; it never posts. The same principle holds everywhere in Bike: AI proposes, Bike checks, and a person confirms. In the books, the person confirming is your accountant.

![A draft bill raised by Spend's rule, waiting in the Inbox to be checked and posted](app-drafts.jpg)

## Statements, worked out by Bike

The trial balance, profit and loss and balance sheet are worked out by Bike from posted entries, and download as CSV. No number in them comes from an AI. Bike adds up the journals, the same way every time, so the same books always give the same statements.

![Accounts: October's trial balance, debits equal to credits](app-accounts.jpg)

![The statement of profit and loss for October](app-profit-loss.jpg)

## Closing a month, and the year

When a month's books are done, an accountant closes it. From then on, nothing can be posted into that month; a correction goes into an open month, as a reversal. The Months page shows each month, open or closed, and who closed it.

![Months: each month open or closed, closed by an admin](app-months.jpg)

When a financial year's books are done, the year-end close closes it.

## Who sees the books

Accounts has its own role. An accountant posts entries and closes months. A viewer reads. Everyone else sees nothing of it: not the balances, not the invoices, not the statements. Admins can see and manage it too. A salesperson working in the Deals app never sees the ledger behind the invoice their deal raised.

Like every other part of Bike, access is checked on every read and write, by Bike and again by the database, and every posting is in the Audit log.

## What it is, and what it isn't yet

Accounts is in beta. It is built for the books of a small company: invoices, bills, receipts, payments, journals and statements, with tax for India, the USA and everywhere else. It doesn't run payroll, value stock, or file returns or e-invoices, and it doesn't connect to banks or to other accounting software yet. If you need those today, the [roadmap](/roadmap) says what comes next.

What it does do is keep the books connected to the work. The purchase that was approved in Spend is the bill your accountant posts, and the report you ask for reads the same ledger.

## Try it

Set up the chart of accounts for your country, add a rule that raises a draft bill when a purchase is received, and post the first draft from your Inbox. The [Accounts page](/product/accounts) has more detail, and the docs cover [Accounts](/docs/accounts), [invoices, bills and payments](/docs/invoices-bills-and-payments), [tax by country](/docs/tax-by-country), and [statements and closing](/docs/statements-and-closing).
