// The actual app's screenshots on the site (Dec 8), taken from
// Freewheel itself by e2e/site-shots.spec.ts on the seeded Fernwood Labs (fernwood-shots, and fernwood-books-shots for
// Accounts), 2× at 1440 × 900, saved as JPEGs in files/. Each is shown in a browser frame with the address it was on
// and opens large on a click (chrome.tsx, Shot).
export type ShotSpec = { src: string; alt: string; address: string; terminal?: true };

const at = (path: string) => `fernwood.bikeapp.si${path}`;
// Claude Code running Bike over MCP (Dec 8): a real session in a terminal, setting up a sales CRM from a write-up and an
// old CRM's CSV exports (fictional data), shown in a terminal frame.
const cc = (src: string, alt: string): ShotSpec => ({ src, alt, address: "claude — ~/fernwood-sales", terminal: true });

// claude.ai running Bike through its connector (Dec 8): a real chat on fernwood.bikeapp.si, the same write-up and
// exports, cropped to the conversation (no account, no other chats).
const cai = (src: string, alt: string): ShotSpec => ({ src, alt, address: "claude.ai" });

export const SHOTS = {
  home: { src: "app-home.jpg", alt: "Home: ask about your data or describe what you need, with Do it yourself for the everyday jobs", address: at("/home") },
  table: { src: "app-table.jpg", alt: "Customer contracts as a table: each contract’s value, dates, owner and step, with a cell being changed", address: at("/a/contracts") },
  board: { src: "app-board.jpg", alt: "Customer contracts as a board by step, each card with its value and dates", address: at("/a/contracts?layout=board") },
  record: { src: "app-record.jpg", alt: "A contract’s record beside the table, with its details, history, renewals and contacts", address: at("/a/contracts") },
  related: { src: "app-related.jpg", alt: "A contract’s contacts, from another sheet, beside its record", address: at("/a/contracts") },
  form: { src: "app-form.jpg", alt: "Maya asking for time off, right in the table", address: at("/a/time-off") },
  command: { src: "app-command.jpg", alt: "⌘K: every app and every everyday job, one search away", address: at("/home") },
  customize: { src: "app-customize-chat.jpg", alt: "Customize beside Customer contracts: say what should change, with how the app works now, pictured and as plain text", address: at("/a/contracts/customize") },
  ontology: { src: "app-ontology-page.jpg", alt: "The Ontology: how Fernwood Labs runs, every connection between its apps, and each app in a sentence", address: at("/ontology") },
  people: { src: "app-people.jpg", alt: "People: everyone with their job title, team and manager", address: at("/people") },
  audit: { src: "app-audit.jpg", alt: "The Audit log for Customer contracts: rules that ran, imports and rows changed, each with who and when", address: at("/audit") },
  employee: { src: "app-employee.jpg", alt: "Maya’s Time off: only her own requests, and only the apps she uses in her sidebar", address: at("/a/time-off") },
  employeeHome: { src: "app-employee-home.jpg", alt: "Maya’s Home: her own everyday jobs, and only the apps she uses", address: at("/home") },
  hiring: { src: "app-hiring.jpg", alt: "Hiring: open roles with their team, hiring manager, salary band and step", address: at("/a/hiring") },
  onboarding: { src: "app-onboarding.jpg", alt: "Onboarding: each starter’s plan with their manager, buddy and IT", address: at("/a/onboarding") },
  timeOff: { src: "app-timeoff-admin.jpg", alt: "Time off for an admin: everyone’s requests, their step and the balance after", address: at("/a/time-off") },
  mcp: { src: "app-settings-mcp.jpg", alt: "Settings › MCP: make a key for your own AI, such as Claude Code", address: at("/settings/mcp") },
  trialBalance: { src: "app-accounts.jpg", alt: "Accounts: October’s trial balance, debits equal to credits", address: at("/accounts/statements/trial-balance") },
  invoice: { src: "app-invoice.jpg", alt: "A tax invoice with CGST and SGST, its receipt and its PDF", address: at("/accounts/sales") },
  profitLoss: { src: "app-profit-loss.jpg", alt: "The statement of profit and loss for October", address: at("/accounts/statements/profit-and-loss") },
  balanceSheet: { src: "app-balance-sheet.jpg", alt: "The balance sheet: equity and liabilities, and assets", address: at("/accounts/statements/balance-sheet") },
  journals: { src: "app-journals.jpg", alt: "Journals: every posted receipt, invoice, bill and payment, numbered without gaps", address: at("/accounts/journals") },
  chart: { src: "app-books-home.jpg", alt: "The chart of accounts with each account’s balance", address: at("/accounts") },
  sales: { src: "app-sales.jpg", alt: "Sales: invoices with their total, what is still open and their status", address: at("/accounts/sales") },
  months: { src: "app-months.jpg", alt: "Months: each month open or closed, closed by an admin", address: at("/accounts/months") },
  ccImport: cc("cc-import-waits.jpg", "Claude Code brings in the old CRM: 12 companies is over its limit, so the import waits for a person, and it lists the gaps it found in the new app"),
  ccCheck: cc("cc-import-check.jpg", "Claude Code checks every row against the old CRM’s exports: companies, contacts, deals and activities all match"),
  ccCustomize: cc("cc-customize.jpg", "Claude Code asks Bike to swap the per-deal reminders for one 7:00 team digest; Bike makes a preview and nothing changes until the admin clicks Apply or says yes"),
  ccDaily: cc("cc-daily.jpg", "Everyday work from Claude Code: this week’s follow-ups, with what is waiting on an approval"),
  ccPlan: { src: "bike-plan.jpg", alt: "The Sales CRM Bike planned from the write-up Claude Code sent: what happens by itself, who sees what, and Create", address: at("/home") },
  ccApprove: { src: "bike-inbox-agent.jpg", alt: "Claude Code’s import waiting in the admin’s Inbox: approve or decline", address: at("/inbox") },
  ccApply: { src: "bike-customize-preview.jpg", alt: "The change Claude Code asked for, previewed in Customize: the old rule struck through, the digest in its place, and Apply", address: at("/a/sales_crm/customize") },
  caiFiles: cai("cai-files.jpg", "In claude.ai: the team’s write-up and four exports from the old CRM, with the ask to plan the sales CRM in Bike"),
  caiPlan: cai("cai-plan.jpg", "claude.ai reads back the Sales CRM Bike planned: sheets, steps, next actions, the approval gate and who sees what; nothing is made until Create"),
  caiDaily: cai("cai-followups.jpg", "Everyday work from claude.ai: this week’s follow-ups, read from the Sales CRM in Bike"),
  caiDigest: cai("cai-digest.jpg", "claude.ai asks Bike to swap the per-deal reminders for a 7:00 digest; Bike’s preview, and nothing changes until the admin clicks Apply or says yes"),
  drafts: { src: "app-drafts.jpg", alt: "A draft bill raised by Spend’s rule, waiting in the Inbox to be checked and posted", address: at("/inbox") },
} satisfies Record<string, ShotSpec>;

export type ShotName = keyof typeof SHOTS;
export const shots = (...names: ShotName[]): ShotSpec[] => names.map((n) => SHOTS[n]);

// The screenshots each topic page shows under "In the app", by the page's path.
export const TOPIC_SHOTS: Record<string, ShotName[]> = {
  "/product/build-from-documents": ["ccPlan", "caiFiles", "caiPlan", "ccCheck", "home", "ontology", "people", "table"],
  "/product/customize": ["ccCustomize", "caiDigest", "ccApply", "table", "board"],
  "/product/rules": ["drafts", "ccCustomize", "caiDigest", "ccApply"],
  "/product/reports": ["ccDaily", "caiDaily", "table", "board", "home"],
  "/product/agents": ["ccImport", "caiPlan", "ccApprove", "ccCheck", "ccDaily", "caiDaily"],
  "/product/accounts": ["invoice", "profitLoss", "balanceSheet", "journals", "chart", "sales", "drafts", "months"],
  "/product/email-replies": ["drafts", "form", "ccApprove", "audit"],
  "/product/audit-log": ["audit", "ccApprove", "record", "table"],
  "/product/access": ["employeeHome", "people", "timeOff", "ccImport"],
  "/product/everyday-work": ["table", "ccDaily", "caiDaily", "record", "related", "form", "command", "hiring", "onboarding"],
  "/solutions/finance": ["trialBalance", "invoice", "drafts", "profitLoss"],
  "/solutions/operations": ["onboarding", "ccDaily", "timeOff", "table", "audit", "ccApprove"],
  "/solutions/people": ["hiring", "onboarding", "people", "timeOff"],
  "/solutions/sales": ["ccPlan", "caiDaily", "ccDaily", "table", "board", "record"],
  "/solutions/professional-services": ["table", "ccDaily", "board", "record", "ccCustomize", "audit"],
  "/open-source": ["home", "ccDaily", "mcp", "ccCheck"],
  "/compare": ["table", "ccCustomize", "customize", "audit"],
  "/about": ["ccPlan", "ccDaily", "home", "audit"],
};

// The screenshots a docs page shows under its lead, by the page's slug.
export const DOC_SHOTS: Record<string, ShotName[]> = {
  home: ["home"],
  "the-data-tab": ["table"],
  "forms-and-records": ["form", "record"],
  "views-and-the-board": ["board"],
  "your-inbox": ["drafts"],
  "search-with-k": ["command"],
  people: ["people"],
  customize: ["customize"],
  "who-sees-what": ["employee", "employeeHome"],
  "audit-log": ["audit"],
  "ontology-and-company-rules": ["ontology"],
  "work-in-bike-from-your-own-ai": ["mcp", "ccImport", "caiPlan", "ccApprove", "ccCustomize", "caiDigest", "ccApply"],
  accounts: ["chart", "trialBalance"],
  "invoices-bills-and-payments": ["invoice", "sales"],
  "statements-and-closing": ["profitLoss", "balanceSheet", "months"],
};
