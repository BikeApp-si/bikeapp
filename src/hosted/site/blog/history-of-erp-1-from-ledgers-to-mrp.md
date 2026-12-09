date: 2026-12-08
series: history

# The history of ERP, part 1: from ledgers to MRP

Before software ran companies, paper did. This first part of our series on the history of ERP covers the years from the first business computers to the planning systems of the 1970s: the problems they solved, and the ideas that still shape every ERP today, Bike included.

## Before computers: the ledger and the card file

For most of the twentieth century, a company's memory lived in ledgers, card files and forms in triplicate. Accounts were kept by hand in double entry, a method written down in Italy in the fifteenth century and still the backbone of every accounting system. Stock was counted on cards. Orders moved from desk to desk in folders.

Punched-card machines arrived in the early 1900s and spread through the 1930s and 1940s. They could sort, count and total cards far faster than clerks, so large companies used them for payroll, billing and inventory counts. But each job was separate. The payroll cards knew nothing about the inventory cards.

![From the first business computer to the companies that would sell ERP, 1951 to 1978](blog-history-1-timeline.png "The dates in this post.")

## The 1950s: the first business computers

In 1951 a British catering company, J. Lyons and Co., ran what is often called the first business application on a computer of its own design, LEO, working out bakery orders and later payroll. In the United States, the UNIVAC I and then IBM's machines moved into large companies and government offices through the 1950s.

The first jobs given to these machines were the ones already done on cards: payroll, accounts, billing, stock records. They were faster, but they were still islands. Each program had its own files, often on its own tapes, and getting a number from one into another meant running another job.

## The 1960s: the bill of materials and inventory control

Manufacturers had a harder problem than counting. To build a product you need its parts, and the parts of those parts, in the right amounts at the right time. The list of what goes into what is the bill of materials, and in the 1960s companies began to keep it on computers.

IBM played a large part here. Its engineers and customers worked on programs that read the bill of materials and the stock on hand, and worked out what to order. Joseph Orlicky, an IBM engineer, is the name most often linked with this work, and with one of its early large uses at the toolmaker Black & Decker in the mid 1960s.

The idea was simple to say and hard to do by hand: start from what you need to ship, work backwards through the bill of materials, subtract what is already in stock or on order, and the rest is what to make or buy, and when.

## The 1970s: MRP

That idea became Material Requirements Planning, or MRP. In 1975 Orlicky published a book of that name, which set out the method for a generation of manufacturers. Through the decade, software companies and manufacturers' own teams built MRP systems on mainframes.

This is also the decade when many of the companies that would later sell ERP were founded:

- In 1972, five former IBM employees started SAP in Germany, building standard software for companies' finance and materials that worked on the data as it was entered, rather than in batches overnight.
- Lawson Software (1975), J.D. Edwards (1977) and Baan (1978) all started in this decade too, each beginning with a part of what would become ERP.
- Oracle was founded in 1977 around a relational database, a different kind of foundation that would matter a great deal later.

MRP changed what a computer did for a company. It no longer only recorded what had happened; it planned what should happen next. But it planned materials only. Money, people, sales and capacity lived elsewhere.

![How MRP works out an order: demand, the bill of materials, what is on hand, then what to order and when](blog-history-1-mrp.png "A worked example, made up for this post.")

## What carried forward

Several ideas from this period are still at the heart of every ERP, Bike included.

**One record, many uses.** The early systems showed the cost of keeping the same facts in many places. Each copy drifted. The answer, worked toward through the 1970s and 1980s, was one shared record that every part of the company reads. In Bike, every app shares one company and one set of people, and work passes between apps through connections and rules, not copies.

**Rules over paper.** MRP turned a planner's judgement into rules a machine could run every night. Bike does the same with your policies: you write them in plain words, and Bike turns them into rules that run the same way every time, with or without AI.

**Double entry never left.** Five hundred years on, debits still equal credits. Bike's Accounts keeps a ledger where posted entries are reversed, never edited, and closed months stay closed, the same discipline a fifteenth century merchant would recognise.

## Next in the series

Part 2 covers the 1980s and 1990s: MRP II, which added money and capacity to the plan, the name "ERP" itself, client and server software, and the big ERP projects that followed.
