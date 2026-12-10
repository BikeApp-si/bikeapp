date: 2026-12-21
series: industry

# Bike for a trading company in India: orders, stock and GST in one place

India has hundreds of thousands of small trading and distribution companies: a few people buying from makers and selling on to shops and builders, often across a state border. Most of them run on Tally for the books, a register or spreadsheet for stock, and phone calls and WhatsApp for orders. The numbers live in three places, and someone puts them together at the end of the month. This post shows what one such company looks like in Bike, from an order to the GST return.

Every screenshot is from Malabar Hardware Distributors, a test company we keep in Bike with sample data. It is made up: the people, customers, items, GSTINs and amounts are all invented, but the screens are the real product.

## The company

Malabar Hardware Distributors sells kitchen and bathroom hardware from Kochi, in Kerala: sinks, taps, cabinet hinges, drawer channels and pipe. It has five people:

- **Anil Mathew,** the owner, and Bike's admin.
- **Deepa Nair,** the accountant.
- **Suresh Kumar,** who sells in Kerala.
- **Joseph Thomas,** who sells in Tamil Nadu.
- **Fathima Rahman,** who runs the warehouse.

Its Settings hold what makes it Indian: rupees, amounts written ₹1,71,500, dates like 10 Nov 2026, a year that starts in April, and India's time.

![Anil’s Home: the company’s two apps, Stock and Sales orders, and Accounts](app-trading-home.jpg "A real screenshot of Bike, from Malabar Hardware Distributors, a made-up company.")

## Two apps, described in words

Anil built two apps in Bike by describing them.

**Stock** keeps the items, each with its HSN code, unit, price, how many are on hand and the level to reorder at, and every stock move, in or out. On hand isn't typed in. Bike adds it up from the moves, and keeps every move: a mistake is put right with another move, never rubbed out. Every morning at nine, Anil gets one email listing the items at or below their reorder level.

**Sales orders** keeps the customers, with their city, state, GSTIN and salesperson, and the orders, each with its lines: item, quantity, rate and amount. An order's total is the sum of its lines. Each order moves through New, Confirmed, Packed, Dispatched and Delivered, or Cancelled.

![The Orders sheet: ten orders at every step, with their customers, salespeople and totals](app-trading-orders.jpg "A real screenshot of Bike, from Malabar Hardware Distributors, a made-up company.")

## Who sees what

The apps say who can see and do what, and Bike checks it on every read and write; the database checks again on its own.

- Anil and Deepa see every order.
- Suresh and Joseph each see only their own customers' orders. Suresh opens Orders and sees five, worth ₹2,16,300, and Accounts isn't in his sidebar at all.
- A salesperson can confirm or cancel a new order, but once it's confirmed, it's the warehouse's.
- Fathima moves confirmed orders on: packed, dispatched, delivered.

![Suresh’s Orders: only his own customers’ orders, and no Accounts in his sidebar](app-trading-suresh.jpg "A real screenshot of Bike, from Malabar Hardware Distributors, a made-up company.")

## An order's journey

Here is one order, SO-1047, from Coimbatore Kitchen World in Tamil Nadu.

**1. Joseph adds it,** with its lines, and clicks Confirm.

**2. The warehouse is asked.** A rule in Sales orders says a confirmed order waits on Fathima to pack it. It lands in her Inbox, under To do, as "Pack the order", and the count beside Sales orders shows it. She doesn't need a message or a call.

![Fathima’s Inbox: SO-1048, waiting on her to pack it](app-trading-fathima-inbox.jpg "A real screenshot of Bike, from Malabar Hardware Distributors, a made-up company.")

**3. Packed, then dispatched.** Fathima clicks Mark packed, and Dispatch when the van leaves. She records the stock going out, one move for each line, marked "Out for SO-1047".

The board shows the whole warehouse at a glance, one column for each step.

![Orders as a board, one column for each step](app-trading-board.jpg "A real screenshot of Bike, from Malabar Hardware Distributors, a made-up company.")

**4. Stock can't go below zero.** The Stock moves sheet keeps a running on-hand after each move, and Bike refuses a move that would take it under zero. When Fathima tries to take out 20 wall mixers with 2 on the shelf, Bike says so in plain words, "Wall mixer has 2, so 20 can't be taken", and nothing is saved.

![A stock move refused: Wall mixer has 2, so 20 can’t be taken](app-trading-below-zero.jpg "A real screenshot of Bike, from Malabar Hardware Distributors, a made-up company.")

**5. Delivered, and the invoice is drafted.** When Fathima clicks Mark delivered, a rule drafts an invoice in Accounts, to the customer, for the order's total at 18% GST. It's a draft: it waits in Deepa's Inbox as "Check and post ₹75,048". Nothing is posted to the books until she checks it and clicks.

![Deepa’s To do: the invoice to Coimbatore Kitchen World for SO-1047, ₹75,048, to check and post](app-trading-draft.jpg "A real screenshot of Bike, from Malabar Hardware Distributors, a made-up company.")

Anil added that rule on December 1, by saying so in Customize: "When an order is delivered, draft an invoice to the customer." Bike showed the change before it was live, he clicked Apply, and the app moved to version 2. Orders delivered in November, before the rule, were invoiced by hand.

## GST, worked out by the books

Malabar is in Kerala. When it sells to a shop in Kerala, GST is split into CGST and SGST, 9% each. When it sells to Tamil Nadu, it is IGST at 18%. Deepa doesn't pick which. Bike's books compare the company's state with the customer's, and work out the place of supply and the tax.

INV/26-27/0002, to Coimbatore Kitchen World, is ₹39,600 before tax. The place of supply is Tamil Nadu (33), so the invoice carries IGST of ₹7,128, and the total is ₹46,728. An invoice to Cochin Home Centre in Kochi would carry CGST and SGST instead.

![INV/26-27/0002 to Coimbatore, place of supply Tamil Nadu (33), with IGST of ₹7,128](app-trading-invoice.jpg "A real screenshot of Bike, from Malabar Hardware Distributors, a made-up company.")

Invoices are numbered in one series per year, INV/26-27/0001 onwards, with no gaps. A posted invoice is never edited: a mistake is put right with a credit note. And money received, such as Cochin Home Centre's payment on November 25, is matched to the invoice it pays.

Purchases work the same way the other round. Malabar buys sinks and taps from a maker in Maharashtra. Deepa enters the bill, ₹1,20,000 before tax, and Bike works out ₹21,600 of IGST it can claim as input credit.

## The GST return tables

At the end of the month, Deepa opens Accounts › Statements › GST returns and picks November. Bike lays out the tables she needs to file:

- **GSTR-3B:** outward taxable supplies of ₹1,93,800, with CGST of ₹9,090, SGST of ₹9,090 and IGST of ₹16,704, and the input tax credit beside them.
- **GSTR-1:** each invoice to a registered customer, with their GSTIN, place of supply, rate and tax; sales to unregistered customers grouped by state; and credit notes.

Each table downloads as a CSV. Bike doesn't file the return itself: Deepa, or the company's CA, files it on the GST portal from these figures. Every figure in them comes from posted invoices and bills, so the return and the books can't disagree.

![November’s GST returns: GSTR-3B and GSTR-1, each table with its CSV](app-trading-gst.jpg "A real screenshot of Bike, from Malabar Hardware Distributors, a made-up company.")

India's rates are kept in Bike as checked on December 5, 2026: from 22 September 2025, nil, 5%, 18% and 40%, with a few special rates. Bike's TDS tables follow section 393(1) of the Income-tax Act, 2025, from 1 April 2026.

## The owner's morning

Anil asked Bike for a Sales dashboard in one sentence, checked the preview, saved it and shared it with everyone. On December 10 it showed 5 open orders worth ₹1,71,500, ₹2,35,100 ordered this month against ₹1,93,800 in November, up 21%, the open orders by step, sales by salesperson, and the biggest open orders. Every number is worked out by Bike from the orders, never by the AI, and when Suresh opens the same dashboard, it shows only his orders.

![Malabar’s Sales dashboard: open orders, their value, ordered this month against last, by step and by salesperson](app-trading-dashboard.jpg "A real screenshot of Bike, from Malabar Hardware Distributors, a made-up company.")

## What it replaces, and what it doesn't

For a company like Malabar, Bike puts orders, stock, the warehouse's work and the books in one place, so an order, its stock moving out and its invoice are the same record seen three ways. Accounts for India is a first version, in beta: it keeps the books, GST and TDS, and lays out the returns. It doesn't file returns, make e-invoices or e-way bills, or connect to your bank, and stock is counted, not valued. Many companies will keep their CA's own software beside it for those for now.

Each app's sheets export as CSV, and so does every table of the statements.

## Set it up for your company

Describe your apps in a few sentences, or upload the spreadsheets and documents you use today, and Bike proposes the apps. Then start the books from Accounts, choose India, and add your GSTIN. Then change anything in Customize as you go. The post on [Accounts](/blog/accounts-books-whose-rules-never-bend) covers the books in more detail.

[Start free](/signup).
