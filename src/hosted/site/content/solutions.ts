// Solutions, by team and by kind of company (topic.tsx). They say how a team could run its work in Bike, with apps
// Bike builds today; no customers are named, and the two app sets are the gallery's own (freewheel/gallery).
import { SHOTS } from "../shots.ts";
import type { Topic } from "./topic.ts";

export const SOLUTIONS: Topic[] = [
  {
    path: "/solutions/finance",
    nav: "Finance",
    summary: "Spend, bills, invoices and the books, in one place",
    eyebrow: "For finance",
    title: "Spend, bills and the books,",
    second: "connected",
    lead: "Purchases, approvals, bills, invoices and the ledger in one system, so a bill is matched to what was ordered and received before it’s paid, and the books are posted by a person, never guessed.",
    sections: [
      {
        label: "Apps a finance team runs",
        title: "From a request",
        second: "to a posted entry",
        cards: [
          ["Purchase requests", "Who asked, for what, from which budget, approved by the right person for the amount."],
          ["Spend and expense claims", "Each person sees their own claims; managers see their team’s; finance sees all of them."],
          ["Supplier bills", "Matched to their purchase and what arrived; paid only once approved."],
          ["Budgets", "Cost centres under each other, with totals that include everything under them."],
        ],
      },
      {
        label: "Rules that hold",
        title: "Your spending policy,",
        second: "written once",
        quote: "Any purchase over ₹2,00,000 needs the finance head’s approval before it’s ordered.",
        paras: [
          "A company rule applies across every app it touches. Before it’s saved, Bike replays it over your last 90 days, so you see which past purchases it would have stopped.",
        ],
      },
      {
        label: "The books",
        title: "Accounts built in,",
        second: "for India, the USA and everywhere",
        points: [
          "A received purchase raises a draft bill; a person checks and posts it",
          "GST and TDS in India, sales tax by state in the USA, a tax you set elsewhere",
          "The trial balance, P&L and balance sheet, worked out by Bike, never by the AI",
          "Closed months stay closed; a posted entry is reversed, never edited",
        ],
      },
      {
        label: "Reports",
        title: "Ask, don’t build",
        second: "a spreadsheet",
        quote: "Spend by cost centre this quarter against budget.",
        paras: ["Every figure is worked out by Bike with the asker’s access. Save it and have it emailed as a PDF every month."],
      },
    ],
    related: ["/product/accounts", "/product/reports", "/product/rules"],
  },
  {
    path: "/solutions/operations",
    nav: "Operations",
    summary: "Requests, projects and suppliers that move by themselves",
    eyebrow: "For operations",
    title: "Work that moves along",
    second: "by itself",
    lead: "Requests, projects, suppliers and assets as apps with steps, owners and dates. Rules move work on, ask the right person to approve, and remind people before a date passes.",
    sections: [
      {
        label: "Apps operations could run",
        title: "Every moving part,",
        second: "in one place",
        cards: [
          ["Requests", "Anyone files one by point and click; it reaches the right owner and moves through its steps."],
          ["Projects", "Each with its owner, its dates and its lines, and a board by step."],
          ["Suppliers and contracts", "Renewal dates watched, with a reminder 90 days before the notice date."],
          ["Assets", "Who has what, since when, and when it’s due back or due for service."],
        ],
      },
      {
        label: "Rules",
        title: "Dates and steps",
        second: "that never slip",
        points: [
          "When a request is approved, start its purchase in Purchasing",
          "Ninety days before a contract’s notice date, move it to Renewal due and remind its owner",
          "Every month, add the office rent by itself",
          "Ask a manager to approve, and wait for them",
        ],
      },
      {
        label: "Know what’s waiting",
        title: "Every person sees",
        second: "what’s theirs",
        paras: ["Waiting on me beside every app, an Inbox, and a morning email only when something waits. Anyone can answer the email in words."],
      },
    ],
    related: ["/product/rules", "/product/everyday-work", "/product/email-replies"],
  },
  {
    path: "/solutions/people",
    nav: "People and HR",
    summary: "Hiring, onboarding and time off, private by default",
    eyebrow: "For people teams",
    title: "Hiring, onboarding and time off,",
    second: "each person seeing only their part",
    lead: "Candidates, new joiners and leave as connected apps. A hire plans their first week in Onboarding; a time-off request checks the balance and waits on the manager; everyone sees only what they should.",
    shot: SHOTS.employee,
    sections: [
      {
        label: "Apps a people team runs",
        title: "From candidate",
        second: "to colleague",
        cards: [
          ["Hiring", "Candidates through their steps, with the hiring manager seeing their own roles’ candidates."],
          ["Onboarding", "When a candidate is hired, their first week is planned by a rule."],
          ["Time off", "Balances kept as a ledger: days are only added or taken, and a mistake is reversed, never rubbed out."],
          ["People", "Everyone, from a team file, with who reports to whom and an org chart."],
        ],
      },
      {
        label: "Private by default",
        title: "Roles that follow",
        second: "the org chart",
        paras: [
          "A person sees their own leave; a manager sees their team’s, down the chain; the people team sees everyone’s. Bike checks it on every read and write, and the database checks it again.",
        ],
      },
      {
        label: "Values by date",
        title: "Salaries and policies",
        second: "as of any day",
        paras: ["Values by date keep what was in force on each day, such as a salary or a leave policy, so past rows read as they were. Payroll itself isn’t in Bike yet."],
      },
    ],
    related: ["/product/access", "/product/rules", "/roadmap"],
  },
  {
    path: "/solutions/sales",
    nav: "Sales and contracts",
    summary: "Customers, deals and renewals, connected to the books",
    eyebrow: "For sales",
    title: "Customers, deals and renewals,",
    second: "never dropped",
    lead: "Customers, deals and contracts as connected apps, each owner seeing their own. Renewals are watched by date, and a won deal can raise a draft invoice for finance to post.",
    sections: [
      {
        label: "Apps a sales team runs",
        title: "From first contact",
        second: "to renewal",
        cards: [
          ["Customers", "One row per customer, with their contacts, deals and contracts linked to it."],
          ["Deals", "Through their steps on a board, each with its owner and value."],
          ["Contracts", "Value a year, start, renews on, notice days and the signed file."],
          ["Orders and invoices", "An order’s lines, and a draft invoice for finance to check and post."],
        ],
      },
      {
        label: "Rules",
        title: "Renewals",
        second: "that remind themselves",
        quote: "Ninety days before a contract’s notice date, move it to Renewal due and remind its owner.",
        paras: ["An AI step can read a signed contract and fill the row, for its owner to confirm before it counts."],
      },
      {
        label: "Reports",
        title: "The pipeline,",
        second: "asked in words",
        quote: "Contracts renewing in the next quarter, by owner, with their value.",
      },
    ],
    related: ["/product/reports", "/product/rules", "/product/accounts"],
  },
  {
    path: "/solutions/professional-services",
    nav: "Professional services firms",
    summary: "Clients, projects, timesheets and spend, as a ready set",
    eyebrow: "For agencies and consultancies",
    title: "A professional services firm,",
    second: "ready to start",
    lead: "Bike’s app set for agencies and consultancies: clients and contracts, projects, timesheets, spend, onboarding, hiring and time off. Added with no AI, then changed in plain words like any other app. In beta.",
    sections: [
      {
        label: "In the set",
        title: "Seven apps,",
        second: "already connected",
        cards: [
          ["Clients and contracts", "Clients with their account owner, their contacts, and contracts with value a year, renewal and notice dates."],
          ["Projects", "Client, contract, project manager, dates and budget, with the budget spent kept as entries that are only added."],
          ["Timesheets", "Hours by person and project, billable or not, valued at each person’s rate on that day."],
          ["Spend", "Expenses and purchases by project, with what’s billable to the client."],
          ["Onboarding", "A plan for each new joiner, with their manager, buddy and tasks."],
          ["Hiring", "Openings, candidates and interviews, with scores and notes."],
          ["Time off", "Requests, balances and the firm’s holidays."],
        ],
      },
      {
        label: "Make it yours",
        title: "Change anything",
        second: "in Customize",
        paras: ["The set is a starting point. Add a step for client sign-off, a rule that flags a project over budget, or a new app for proposals, in words, with every change previewed before it’s live."],
      },
    ],
    related: ["/gallery/services-firm", "/product/customize", "/solutions/finance"],
  },
  {
    path: "/solutions/schools",
    nav: "Schools",
    summary: "Admissions, fees, attendance and exams for a K-12 school",
    eyebrow: "For schools",
    title: "A K-12 school,",
    second: "ready to start",
    lead: "Bike’s app set for a K-12 school (CBSE): classes and students, admissions, fees, attendance, exams and report cards, and staff leave. Added with no AI, then changed in plain words. In beta.",
    sections: [
      {
        label: "In the set",
        title: "Six apps",
        second: "a school runs on",
        cards: [
          ["Classes and students", "Classes and sections with their class teacher, students with admission and roll numbers, and transfer certificates."],
          ["Admissions", "Enquiries, then applications, through their steps to a new student."],
          ["Fees", "Fee structures by class, a fee card for every student (added in one go, shown first, all or none), payments, concessions, and what’s owing and overdue."],
          ["Attendance", "Absences by section and date, with the reason and when parents were called."],
          ["Exams and report cards", "Exams, marks out of 20 and 80 with grades, and each term’s report card."],
          ["Staff leave", "Leave for teachers and staff, and the substitutions it needs, period by period."],
        ],
      },
      {
        label: "Who sees what",
        title: "Teachers, office",
        second: "and leadership",
        paras: ["Each role sees its part: the principal, the office, the accountant, teachers and class teachers each have their own. Change who sees what in Customize."],
      },
    ],
    related: ["/gallery/cbse-school", "/product/customize", "/pricing"],
  },
];
