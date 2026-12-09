// bikeapp.si/features: what Bike does, grouped, in the product's own words. Bike 1's page
// (hosted/components/landing/features.tsx), word for word, in the dark look (F17). The part about Bike's MCP server
// is #mcp, where the home page's "Connect your Claude" lands.
import type { RouteDef } from "../../web/routes.ts";
import { Icon } from "../../web/icons.tsx";
import { Band, LINK, MoreLink, PageIntro, SECOND, SOFT, Shot, ShotGrid, SitePage, StartFreeCta } from "./chrome.tsx";
import { SHOTS, shots } from "./shots.ts";

// Each group ends with a link to the page that says more.
export const GROUPS: { icon: string; title: string; id?: string; items: string[]; more?: { href: string; label: string } }[] = [
  {
    icon: "hammer",
    title: "Build",
    more: { href: "/how-it-works", label: "How Bike builds from your documents" },
    items: [
      "Build your whole company from your write-up, policies and an export, with Build all",
      "One question when your data and your policies disagree, never more",
      "One app at a time from a message in chat",
      "Start from a ready app set, for a CBSE school or a professional services firm, with no AI (beta) [adding a set from Home: coming]",
      "Also changes: what a new app needs from the ones you have, applied together",
      "Import CSV and Excel files, matched to your columns",
      "A file that uses a choice the app doesn’t have offers to add it, then brings every row in",
      "The Ontology page: how your company runs, in plain paragraphs",
    ],
  },
  {
    icon: "pencil-ruler",
    title: "Change",
    items: [
      "Customize any app by saying what should change",
      "Turn typed text into a link to another app’s rows, with every row shown before it moves and the typed values kept",
      "See the app as it will read before it changes",
      "See what a change does to today’s rows",
      "A question with choices when a request isn’t clear",
      "Connections and rules that read a change are checked and fixed with it",
      "Change a form in words: its tabs, what a new row asks first, and questions shown only when relevant",
      "Company rules: one policy across every app, kept in the Ontology",
      "Every version kept, and the Ontology’s past versions to read or download",
    ],
    more: { href: "/how-it-works", label: "How changes are checked" },
  },
  {
    // Bike's MCP server for admins (Bike 1's M36).
    icon: "terminal",
    title: "From Claude Code",
    id: "mcp",
    items: [
      "Admins connect their own Claude Code, or any AI that speaks MCP, with a key from Settings › MCP, named for it and shown once",
      "Read your apps, their rows, Waiting on me, the Audit log and the Ontology, only as far as you may see them",
      "Add and change rows and move them to their next step, with the same checks and rules as in Bike",
      "Customize an app in words from your AI: you read the changes first, and they apply only after you say yes",
      "Every change made through a key is in the Audit log, marked with the key’s name",
      "Any admin can see every key, when it was last used, and revoke it",
    ],
  },
  {
    icon: "mouse-pointer-click",
    title: "Work",
    items: [
      "Tables with filters and sorting, and a panel for each row",
      "Forms that read like a short document: choices as buttons, people with their initials, amounts formatted as you type",
      "A new row asks only what it must; the rest waits in tabs, filled in later",
      "Change any answer where it is, in the record or straight in the table, with Undo",
      "Add a row at the bottom of the table",
      "An order’s or a purchase’s lines in its record, with the total following as you type",
      "Add one for every row: a fee card for every student of a class, shown first, then all or none",
      "The status as a dropdown, with only the moves you may make",
      "Linked rows previewed when you hover them",
      "Change many rows at once, and export to CSV",
      "A board by step: drag a card on, with the same checks as anywhere else",
      "Each record shows the rows that point at it, such as a contract’s renewals and contacts, and adds one already linked",
      "Notes on any row, kept with who wrote them and when",
      "Each row’s History: what changed, who changed it, and when",
      "Cost centres and categories under each other, with totals that include everything under them",
      "Balances kept as a ledger: leave and stock entries are only added, and a wrong one is reversed",
      "Price lists, salaries and limits by date: the value in force on each day",
    ],
  },
  {
    icon: "search",
    title: "Find",
    items: [
      "Saved views, your own or shared with everyone who sees the sheet",
      "Show, hide, reorder and resize columns; they stay as you left them",
      "Group rows by step, person, team, choice or month, with subtotals",
      "Search a sheet: press / and type",
      "⌘K: go to any app, row or page, or start a new row",
      "Describe the rows you want in plain words, and get the filters",
      "Move through a table, open rows and change their status from the keyboard",
      "Duplicates and gaps found for admins: the same name, email or phone written two ways, and required answers left empty",
      "Merge two rows after seeing what moves: every link follows the row kept",
    ],
  },
  {
    icon: "landmark",
    title: "Accounts (India, the USA and Everywhere, beta)",
    id: "accounts",
    items: [
      "A chart of accounts set up for your country, changed as you need",
      "Journals posted and reversed, never edited; numbers with no gaps; closed months stay closed",
      "Tax invoices with CGST and SGST, or IGST, by place of supply, with HSN and SAC codes and GSTIN checks",
      "Bills with input tax credit, and TDS deducted by section",
      "In the USA, sales tax by the customer’s state; Everywhere, a tax you set yourself",
      "Receipts and payments that settle invoices and bills, and credit and debit notes",
      "The trial balance, P&L and balance sheet in the Schedule III layout",
      "GSTR-1 and GSTR-3B figures and a TDS summary, as CSV and PDF, to file yourself or through your accountant",
      "The year-end close, and an Accounts role: an accountant posts, a viewer reads, everyone else sees nothing",
      "Your apps raise draft invoices and bills, such as a received purchase’s bill; a person checks and posts each one",
    ],
  },
  {
    icon: "workflow",
    title: "Automate",
    items: [
      "Rules when a row is added, reaches a step, changes, or a date comes",
      "Rules that repeat on a schedule and add rows by themselves, such as the office rent every month",
      "Ask a person to approve or decline, and wait for them",
      "Email the people a rule names",
      "Start or update a row in another app",
      "AI suggestions a rule asks for, which a person confirms",
      "See what a rule would have done on your last 90 days before saving it",
      "Rules that would loop are refused",
    ],
  },
  {
    icon: "bell",
    title: "Know what’s waiting",
    items: [
      "An Inbox: what waits on you, what you’re waiting on, and what others did to your rows",
      "A count beside each app of what waits on you",
      "Waiting on me, in every table",
      "A morning email, only when something waits",
      "For admins, a Monday email of what changed last week",
    ],
  },
  {
    icon: "chart-column",
    title: "Reports",
    items: [
      "Ask a question about your data in chat",
      "A chart and a table, with how it was worked out",
      "Says plainly what the data can’t answer",
      "Change the report by replying",
      "Download as CSV or PDF",
      "Run again later, beside the first answer",
      "Save a report, and have it emailed to you as a PDF every day, week or month",
      "Search your chats",
    ],
  },
  {
    icon: "users",
    title: "People and access",
    items: [
      "Sign in with a code sent to your work email",
      "Each app’s roles: every row, only your own, or your team’s",
      "Admins build and change; everyone else works by point and click",
      "People from a team file, with who reports to whom, and an org chart",
    ],
  },
  {
    icon: "shield-check",
    title: "Trust",
    more: { href: "/security", label: "How Bike keeps your data safe" },
    items: [
      "Every change, and every rule that ran, in the Audit log",
      "AI proposes; nothing is live until a person confirms",
      "Uploaded files are read as data, never as instructions",
      "Each company’s data kept apart, checked on every read and write",
      "Hosted on Amazon Web Services in Mumbai, India, or on your own server with the open-source Bike",
    ],
  },
];

export function FeaturesPage() {
  return (
    <SitePage title="Features · Bike" description="Everything Bike does: build from your documents, change in plain words, work by point and click, automate, report.">
      <main>
        <PageIntro
          eyebrow="Features"
          title={
            <>
              Everything Bike does, <span style={SECOND}>in one place</span>
            </>
          }
        >
          Build it from what you have, change it in plain words, and run it by point and click.
        </PageIntro>

        <Band width={1088} style="padding-top:64px">
          <Shot {...SHOTS.customize} />
        </Band>

        <div style="border-top:1px solid #E3E6EA">
          <Band>
            <div style="display:grid;column-gap:40px;row-gap:48px;grid-template-columns:repeat(auto-fit,minmax(300px,1fr))">
              {GROUPS.map(({ icon, title, id, items, more }) => (
                <div id={id} style="scroll-margin-top:24px">
                  <h2 style="margin:0;display:flex;align-items:center;gap:10px;font-size:21px;font-weight:600;letter-spacing:-.01em;color:#0F172B">
                    <span style={`display:inline-flex;color:${LINK}`}>
                      <Icon name={icon} size={20} />
                    </span>
                    {title}
                  </h2>
                  <ul style="margin:16px 0 0;padding:0;list-style:none;display:flex;flex-direction:column;gap:10px">
                    {items.map((it) => (
                      <li style={`padding-bottom:10px;border-bottom:1px solid #E3E6EA;font-size:15.5px;line-height:1.5;color:${SOFT}`}>{it}</li>
                    ))}
                  </ul>
                  {more ? <MoreLink href={more.href}>{more.label}</MoreLink> : null}
                </div>
              ))}
            </div>
          </Band>
        </div>

        <Band width={1088} style="padding-bottom:0">
          <Shot {...SHOTS.board} />
          <div style="margin-top:40px">
            <ShotGrid items={shots("record", "ccDaily", "form", "command", "ccImport", "people", "invoice", "mcp")} />
          </div>
        </Band>

        <p style={`margin:40px auto 0;max-width:760px;padding:0 24px 80px;text-align:center;font-size:16px;color:${SOFT}`}>
          Speed at 10 million rows: 39 of 40 everyday actions under 100 ms.{" "}
          <a href="/performance" style="font-weight:600">
            See the numbers
          </a>
        </p>

        <StartFreeCta />
      </main>
    </SitePage>
  );
}

export const featuresRoutes: RouteDef[] = [{ method: "get", path: "/features", access: "root", handle: (c) => c.html(<FeaturesPage />) }];
