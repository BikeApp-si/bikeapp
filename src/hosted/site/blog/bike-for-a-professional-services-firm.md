date: 2026-12-11
series: industry

# Bike for a professional services firm

An agency, a consultancy or a studio of 10 to 50 people runs on a few things done well: client contracts that renew on time, hires who start ready, time off that doesn't surprise anyone, and books that add up. This post walks through setting Bike up for a firm like that, and then a week of work in it. Every screenshot is from Fernwood Labs, a test company we keep in Bike with sample data, so the clients, people and amounts are made up, but the screens are the real product.

## Start with how the firm works

Most firms already have their way of working written down somewhere: an onboarding document for new hires, a leave policy, a spending policy, a spreadsheet of client contracts, a team list with who reports to whom. Bike starts from those.

Setup first asks about the company and its people. A team file with names, job titles, teams and managers becomes the People list and an org chart. Fernwood Labs has 14 people across Leadership, Engineering, Growth, Operations and Finance, each with a manager, which is what lets Bike later answer questions like "whose team is this person on?" without anyone typing it twice.

![People: everyone with their job title, team and manager](app-people.jpg)

Then, on Home, you attach what you have and describe the work in plain words. For a services firm the write-up might say how a client contract moves from draft to signed, how much notice each contract needs before it renews, who approves leave, what a new starter needs in their first week, and what a purchase over a certain amount needs before it is ordered. Policies go in as they are. So does the old contracts spreadsheet.

Bike reads all of it as information about your company. A line in a document that tries to give Bike orders is flagged in the Audit log and never followed. Documents are data, never instructions.

## Read the plan, then build

Bike answers with a plan: every app written out in plain words. For each one, its sheets and their questions, its steps, who sees what, what happens by itself, and how many rows it brings in from your files. Apps are planned together, so the connections between them are in the plan too, such as a hire starting a plan in Onboarding.

If your data and your policies disagree, for example the export has a purchase the spending policy would never allow, Bike asks one question rather than guessing. Reply to change anything in the plan. Nothing exists yet.

When the plan reads right, an admin clicks Build all, and every app is made in one go as its first version, with an entry on the Audit log. (A single app described in a sentence works the same way, with a Create button.) This is the rule that runs through all of Bike: AI proposes, Bike checks, and a person confirms. Nothing is live until a person clicks.

## The apps the firm gets

Fernwood Labs runs on six apps: Hiring, Onboarding, Time off, Spend, Tools and budgets, and Customer contracts, beside People and Accounts. Bike keeps a page that describes all of them, the Ontology, written by Bike from the apps themselves, never by the AI. It lists every connection between the apps and each app in a sentence.

![The Ontology: how Fernwood Labs runs, every connection between its apps, and each app in a sentence](app-ontology-page.jpg)

Home is where everyone starts. Admins can ask about the company's data or describe something new, and under Do it yourself are the everyday jobs: add an expense, open a role, plan a starter's first week, add a tool, add a person, start a new contract, request time off, request a purchase, set a budget.

![Home: ask about your data or describe what you need, with Do it yourself for the everyday jobs](app-home.jpg)

**Customer contracts** is the app a services firm watches most. Each contract has its customer, value a year, start date, renewal date, notice period, owner and the signed contract file. Its steps are Draft, Signed, Active, Renewal due, and then Renewed or Ended. It also has a sheet of renewals and a sheet of contacts, linked to their contract.

![Customer contracts as a table: each contract’s value, dates, owner and step, with a cell being changed](app-table.jpg)

**Hiring** holds openings, candidates and interviews: each role with its team, hiring manager, salary band and step.

**Onboarding** holds a plan for each starter, with their manager, buddy and IT contact, and the tasks for their first week.

**Time off** holds requests, balances and holidays. Balances are kept as a ledger: days are only added or taken, and a mistake is reversed, never rubbed out.

**Spend** holds purchases, purchase lines and expenses. **Tools and budgets** holds the firm's tools, seats and budgets.

**Accounts** is the books, built into Bike, set up here for India: GST invoices with CGST and SGST, or IGST, by place of supply, with HSN and SAC codes.

If you would rather not start from your own documents, Bike also has a ready app set for agencies and consultancies, in beta, with clients and contracts, projects, timesheets, spend, onboarding, hiring and time off, added with no AI. The [professional services page](/solutions/professional-services) lists what is in it.

## A week at the firm

Here is what a week looks like once the apps are live. Almost none of it uses AI.

**Monday: contracts.** The contract managers open Customer contracts. The board shows every contract by step, each card with its value and dates. A card is dragged on to the next step with the same checks as anywhere else.

![Customer contracts as a board by step, each card with its value and dates](app-board.jpg)

Clicking a contract opens its record beside the table: its details, its history, its renewals and its contacts. The buttons at the top are only the moves allowed from where it stands. For Lumen Retail, an Active contract, that is Back to Signed, End contract and Renewal due. The record also works out the notice date: 60 days' notice on a contract that renews on Mar 31, 2027 means a notice date of Jan 30, 2027.

![A contract’s record beside the table, with its details, history, renewals and contacts](app-record.jpg)

The Contacts tab shows the people at the client, from the contacts sheet, and a new contact added there is already linked to the contract.

![A contract’s contacts, from another sheet, beside its record](app-related.jpg)

**Renewals that remind themselves.** Customer contracts has a rule: 60 days before a contract's notice date, it moves to Renewal due and waits on its owner, who then marks it renewed or ends it. Nobody has to keep a calendar of notice dates. On the Audit log you can see the rule at work, moving Lumen Retail from Active to Renewal due on its own, and on the board that contract now sits in the Renewal due column. Rules like this run in Bike itself, so they keep going even if the AI is down. The day runs without AI.

**Tuesday: a hire becomes a starter.** Hiring shows the open roles and the filled ones. When a candidate is marked Hired, a connection starts their plan in Onboarding with their name, start date and manager, and both apps record it in the Audit log.

![Hiring: open roles with their team, hiring manager, salary band and step](app-hiring.jpg)

In Onboarding, each starter's plan then gets its buddy and IT contact. Ana Ruiz starts with Priya Nair as her manager, Maya Chen as her buddy and Jon Bell for IT.

![Onboarding: each starter’s plan with their manager, buddy and IT](app-onboarding.jpg)

**Wednesday: time off.** Maya wants a few days before the new year. She asks for it right in the Time off table, picking the type and the dates, as she would in a spreadsheet, but with the checks of a form.

![Maya asking for time off, right in the table](app-form.jpg)

Her request comes in as Submitted and waits to be approved. An admin, or anyone whose role sees every request, sees all of them, with each one's step and the balance left after it.

![Time off for an admin: everyone’s requests, their step and the balance after](app-timeoff-admin.jpg)

**Thursday: a bill and an invoice.** The laptop for the new starter was bought through Spend. When the purchase came in, Spend's rule raised a draft bill in Accounts, and it now waits in the Inbox for someone to check and post it. Apps raise drafts; a person posts them. The AI never posts.

![A draft bill raised by Spend’s rule, waiting in the Inbox to be checked and posted](app-drafts.jpg)

On the sales side, Accounts lists the firm's invoices with their total, what is still open and their status: open, part paid or paid.

![Sales: invoices with their total, what is still open and their status](app-sales.jpg)

Each invoice is a proper tax invoice. This one, for brand strategy work, carries the client's GSTIN, the place of supply, the SAC code, and GST at 18% split into CGST and SGST, with the receipt that settled it and a PDF to send.

![A tax invoice with CGST and SGST, its receipt and its PDF](app-invoice.jpg)

**Friday: the books.** The trial balance is worked out by Bike, never by the AI, and debits always equal credits. Posted entries are reversed, never edited, and numbers have no gaps. When a year ends, Bike offers to close it, and a closed month stays closed. GST and TDS figures come out as CSV and PDF, for you or your accountant to file; Bike files nothing for you. There is more on the [Accounts page](/product/accounts).

![Accounts: October’s trial balance, debits equal to credits](app-accounts.jpg)

**Any day: the Audit log.** Every change is there: who made it, which app, what happened, and when. Rules that ran are listed by their name, beside the imports and rows people changed. Only admins see it, and it downloads as a CSV.

![The Audit log for Customer contracts: rules that ran, imports and rows changed, each with who and when](app-audit.jpg)

## When the firm changes how it works

Sooner or later the firm wants something different. Say big contracts now need a legal check before they are signed. An admin opens Customer contracts and clicks Customize, beside Data. It opens straight to a chat, with the app on the right, drawn as a picture and written as plain text: its steps, who can see and do what, and its sheets.

![Customize beside Customer contracts: say what should change, with how the app works now, pictured and as plain text](app-customize-chat.jpg)

The admin writes the change the way they would say it:

> Add a Legal review step before Signed, only for contracts over $50,000.

Bike replies with the change in plain words and a preview of the app as it will be: new parts marked, changed parts with the old words struck through, what it does to today's rows, and anything in other apps that reads what is changing, listed under Also changes. If the request isn't clear, Bike asks one question with choices. Nothing is live until the admin clicks Apply, and every version of the app is kept. The post [Customize: change an app by saying what should change](/blog/customize-change-an-app-in-plain-words) goes through it in detail.

## Who sees what

Every app says who can see and do what, and Bike checks it on every read and write; the database checks it again on its own. In Customer contracts, the contract managers, Wade Wilson and Krishna, see every contract, add, edit and move them, and can change how the app works. Contract owners see only their own contracts, and can edit and move them. Everyone else sees nothing.

So when Maya, a backend engineer, signs in, Bike looks different. Her Home greets her by name and offers only her own everyday jobs: add an expense, request a purchase, request time off. Her sidebar shows only the apps she uses. There is no Customer contracts, no Accounts, no Audit log, no Ontology and no Settings.

![Maya’s Home: her own everyday jobs, and only the apps she uses](app-employee-home.jpg)

In Time off she sees only her own requests, with her balance after each one.

![Maya’s Time off: only her own requests, and only the apps she uses in her sidebar](app-employee.jpg)

The same holds for the AI: when Maya asks a question about her data, the answer is worked out with her access, so it can only use what she may see. There is more on roles on the [access page](/product/access).

## Set it up for your firm

You don't need a consultant or a project plan. Write down how your firm works, attach your policies and your contracts spreadsheet, read the plan, and click Build all. Then change anything in Customize as the firm grows.

[Start free](/signup), or read how Bike fits [professional services firms](/solutions/professional-services).
