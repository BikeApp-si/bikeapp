// bikeapp.si/how-it-works: the engineering. AI designs, the kernel checks and runs; apps are files in a fixed schema,
// not code. Bike 1's page (hosted/components/landing/how-it-works.tsx), word for word, in the dark look (F17).
import type { Child } from "hono/jsx";
import type { RouteDef } from "../../web/routes.ts";
import { Icon } from "../../web/icons.tsx";
import { Band, BuildCost, Card, DIM, LINK, MoreLink, PageIntro, SECOND, SOFT, Shot, ShotGrid, SitePage, StartFreeCta } from "./chrome.tsx";
import { SHOTS, shots } from "./shots.ts";

const FLOW: { icon: string; title: string; text: string; ai: boolean }[] = [
  { icon: "file-text", title: "Your words and documents", text: "A sentence, or your write-up, policies and an export", ai: false },
  { icon: "sparkles", title: "AI writes a plan", text: "In Bike’s building blocks, by name", ai: true },
  { icon: "shield-check", title: "The kernel checks it", text: "Every sheet, column, step and person", ai: false },
  { icon: "git-branch", title: "An app, versioned", text: "Live when you click, never before", ai: false },
  { icon: "cpu", title: "The kernel runs it", text: "Forms, steps, rules, every day", ai: false },
];

// Customer contracts as Bike writes it out in Customize (screen 6c, version 5).
const CAPABILITY: [string, string][] = [
  ["Contracts sheet", "Customer (text, required), Value a year (money, required), Start (date), Renews on (date, Start + 1 year), Notice (days, 30), Owner (person, whoever adds it), Signed contract (file)."],
  ["Steps", "Draft → Signed → Legal review, for contracts over $50,000 → Active → Renewal due → Renewed or Ended"],
  ["What happens by itself", "90 days before a contract’s notice date, move it to Renewal due and remind its owner. When a signed PDF is added, an AI step reads it and fills the row for the owner to confirm."],
  ["Who can see and do what", "Wade, Krishna and Lena see every contract and change how it works. Contract owners see and move their own. Everyone else sees nothing."],
  ["Connections", "People fills Owner."],
];

const BLOCKS = [
  { title: "Sheets", text: "A list, a document with lines (an order and its items), an allocation (a payment spread across bills, never more than it holds), a tree (cost centres under each other, with totals), a ledger (leave or stock: entries only added, a balance kept), or values by date (a price list, salaries)." },
  { title: "Columns", text: "18 types: money, dates, people, files, choices, links to other apps, and computed columns that stay right on every change." },
  { title: "Steps", text: "The life of a row, Draft to Paid, with who may move it on, and steps that can’t be skipped while a condition holds." },
  { title: "Roles", text: "Who sees and does what: every row, only their own, or their team’s. Checked on every read and write." },
  { title: "Rules", text: "When a row is added, reaches a step, changes, or a date comes, or on a schedule (the office rent every month): start or update a row elsewhere, move a step, notify, ask a person to approve, or ask AI to suggest a value." },
];

const FORMED = [
  { icon: "file-search", title: "Read", text: "Bike reads your documents as data. A line that tries to give it orders is flagged in the Audit log, never followed." },
  { icon: "pen-line", title: "Plan", text: "The AI writes the app in Bike’s building blocks, by name, with its rules as plain sentences. It never writes code and never touches your data." },
  { icon: "shield-check", title: "Check", text: "The kernel checks every sheet, column, step and person against what exists. Anything invented is refused: the AI gets one try to fix it, or Bike says it couldn’t." },
  { icon: "book-open", title: "Preview", text: "You read the plan in plain words, see what it does to today’s rows, and see each rule replayed on your last 90 days before it’s saved." },
  { icon: "circle-check", title: "Apply", text: "One click applies it all in one go, as a new version with an Audit log entry. A change that moves data you already have (a typed customer becoming a link to Customers) shows every row it moves and every row it can’t first; if any can’t, nothing moves, and the old values are kept." },
];

const CONNECTED = [
  "When a candidate is hired, their first week is planned in Onboarding.",
  "A bill is matched to its purchase order and what arrived before it can be paid.",
  "A time-off request checks the person’s balance and waits on their manager.",
  "A contract’s renewal starts a purchase request for the budget owner.",
  "A received purchase raises a draft bill in Accounts, for a person to check and post.",
];

const CHEAP = [
  { title: "It sees the shape, not your rows", text: "The AI gets how your apps are set up. Of your data it sees only what a task needs: 20 sample rows to map a file, a report’s result table, or the one row a suggestion is about." },
  { title: "It writes once; the kernel runs for free", text: "An app is written once. Every form, step, rule, reminder and report after that runs in Bike’s own engine, at no AI cost." },
  { title: "Small jobs, small model", text: "Mapping a file’s columns, wording a report’s sentence and suggesting a value use a small, cheap model; only planning uses the large one." },
  { title: "Mistakes are caught before they cost", text: "The kernel’s checks catch a wrong answer at once, so a plan is fixed in one short retry, not rebuilt." },
];

const TRUST = [
  { icon: "layers", title: "The kernel is the only writer", text: "Screens, imports, rules and AI plans all go through it, in one transaction: checked, applied, rules run, recorded." },
  { icon: "cpu", title: "Same input, same result", text: "Rules run the same way every time, never by a model deciding on the day. A rule that would loop is refused when it’s saved." },
  { icon: "lock", title: "Two locks on your data", text: "Bike checks access on every read and write, and the database itself keeps each company apart and the logs append-only." },
  { icon: "scroll-text", title: "Nothing live until you click", text: "No plan, change or AI suggestion reaches your data until a person confirms it, and every change is in the Audit log." },
];

const H2 = "margin:16px 0 0;font-size:clamp(28px,3.4vw,38px);line-height:1.12;font-weight:700;letter-spacing:-.03em;color:#0F172B";
const LEAD = `margin:16px 0 0;font-size:17px;line-height:1.6;color:${SOFT}`;
const RULE = "border-top:1px solid #E3E6EA";

// A section's number, in a small blue ring.
function Num({ n }: { n: number }) {
  return (
    <span style="display:inline-flex;width:28px;height:28px;align-items:center;justify-content:center;border-radius:50%;border:1px solid #BBDDFF;background:#EFF7FF;font-size:14px;font-weight:600;color:#1673D1">
      {n}
    </span>
  );
}

// Two columns side by side on a wide screen, one under the other on a phone.
function Split({ cols, children }: { cols: string; children?: Child }) {
  return <div style={`display:grid;gap:40px;align-items:center;grid-template-columns:repeat(auto-fit,minmax(min(100%,${cols}),1fr))`}>{children}</div>;
}

export function HowItWorksPage() {
  return (
    <SitePage title="How it works · Bike" description="How Bike forms an ERP that fits your company in minutes, for cents of AI: AI designs, Bike's kernel checks and runs.">
      <main>
        <PageIntro
          eyebrow="How it works"
          title={
            <>
              AI designs your ERP.
              <br />
              <span style={SECOND}>Bike’s kernel runs it.</span>
            </>
          }
        >
          Bike forms an ERP that fits your company in minutes, for cents of AI, and then runs it every day without AI. Here is the engineering that makes that work.
        </PageIntro>

        {/* 1. The idea, as a flow */}
        <Band style="padding-top:64px" width={1180}>
          <section aria-label="How an app comes to life">
            <ol style="margin:0;padding:0;list-style:none;display:grid;gap:12px;grid-template-columns:repeat(auto-fit,minmax(180px,1fr))">
              {FLOW.map(({ icon, title, text, ai }) => (
                <li class="card" style="display:flex;flex-direction:column;gap:8px;padding:16px;border:1px solid #E3E6EA;border-radius:14px;background:#FFFFFF">
                  <span
                    style={`display:inline-flex;width:fit-content;align-items:center;gap:6px;padding:2px 9px;border-radius:999px;font-size:12.5px;font-weight:500;${ai ? "background:#EFF7FF;color:#1673D1" : `border:1px solid #E3E6EA;color:${DIM}`}`}
                  >
                    <Icon name={icon} size={13} strokeWidth={2} />
                    {ai ? "AI" : "No AI"}
                  </span>
                  <span style="font-size:16px;font-weight:600;line-height:1.3;color:#0F172B">{title}</span>
                  <span style={`font-size:14.5px;line-height:1.45;color:${DIM}`}>{text}</span>
                </li>
              ))}
            </ol>
            <p style={`margin:24px auto 0;max-width:760px;text-align:center;font-size:15.5px;line-height:1.6;color:${DIM}`}>
              AI is used where judgment helps: turning how you work into a design. Everything after the check is Bike’s own code.
            </p>
          </section>
        </Band>

        {/* 2. What an app is */}
        <div style={RULE}>
          <Band>
            <Split cols="420px">
              <div style="align-self:start">
                <Num n={1} />
                <h2 style={H2}>An app is a file, not code</h2>
                <p style={LEAD}>
                  Each area of your company (hiring, spend, contracts) is an app: a small file in a fixed schema that Bike’s kernel knows how to run. Because it is data, not code, it can be checked before it’s live, versioned, and changed in plain words.
                </p>
                <div style="margin-top:24px;display:flex;flex-direction:column;gap:12px">
                  {BLOCKS.map((b) => (
                    <div style="font-size:15.5px;line-height:1.55">
                      <span style="font-weight:600;color:#0F172B">{b.title}</span>
                      <span style={`color:${SOFT}`}> · {b.text}</span>
                    </div>
                  ))}
                </div>
              </div>
              <figure style="margin:0;align-self:start;padding:24px;border:1px solid #E3E6EA;border-radius:14px;background:#FFFFFF">
                <div style="display:flex;align-items:baseline;padding-bottom:12px;border-bottom:1px solid #E3E6EA">
                  <span style="flex:1;font-size:16px;font-weight:600;color:#0F172B">How Customer contracts works</span>
                  <span style={`font-size:14px;color:${DIM}`}>Version 5</span>
                </div>
                <div style="margin-top:16px;display:flex;flex-direction:column;gap:16px">
                  {CAPABILITY.map(([head, text]) => (
                    <div>
                      <div style="font-size:15.5px;font-weight:600;color:#0F172B">{head}</div>
                      <div style={`margin-top:4px;font-size:15px;line-height:1.6;color:${SOFT}`}>{text}</div>
                    </div>
                  ))}
                </div>
                <figcaption style={`margin-top:20px;padding-top:12px;border-top:1px solid #E3E6EA;font-size:13.5px;color:${DIM}`}>
                  An app as Bike shows it to an admin. Change any line by saying so.
                </figcaption>
              </figure>
            </Split>
          </Band>
        </div>

        {/* 3. How an app is formed */}
        <div style={RULE}>
          <Band>
            <div style="max-width:760px">
              <Num n={2} />
              <h2 style={H2}>How an app is formed</h2>
              <p style={LEAD}>Five steps, from your words to a working part of your ERP, usually in about a minute.</p>
            </div>
            <ol style="margin:40px 0 0;padding:0;list-style:none;display:grid;gap:24px;grid-template-columns:repeat(auto-fit,minmax(190px,1fr))">
              {FORMED.map(({ icon, title, text }) => (
                <li style="display:flex;flex-direction:column;gap:8px">
                  <span style={`color:${LINK}`}>
                    <Icon name={icon} size={20} />
                  </span>
                  <span style="font-size:18px;font-weight:600;color:#0F172B">{title}</span>
                  <span style={`font-size:15px;line-height:1.6;color:${SOFT}`}>{text}</span>
                </li>
              ))}
            </ol>
            <div style="margin-top:56px">
              <Split cols="380px">
                <div>
                  <h3 style="margin:0;font-size:24px;font-weight:600;letter-spacing:-.01em;color:#0F172B">A whole company at once</h3>
                  <p style={LEAD}>
                    Upload your write-up, policies and an export, and Bike plans every app in order, so each can use the ones before it, with the data each brings in. It asks one question when your data and your policies disagree, and builds them all when you click Build all.
                  </p>
                </div>
                <Shot src="plan.png" alt="Bike plans six apps in order, with the data each brings in, from a company's documents" />
              </Split>
            </div>
          </Band>
        </div>

        {/* 4. Why it fits any business */}
        <div style={RULE}>
          <Band>
            <Split cols="420px">
              <Shot {...SHOTS.ontology} />
              <div>
                <Num n={3} />
                <h2 style={H2}>Why it fits any business</h2>
                <p style={LEAD}>
                  Every company is made of the same few things: records, the steps they go through, who may do what, and what should happen next. Bike’s building blocks combine into any process, and connections join apps so work passes between them:
                </p>
                <ul style="margin:16px 0 0;padding:0;list-style:none;display:flex;flex-direction:column;gap:10px">
                  {CONNECTED.map((c) => (
                    <li style={`display:flex;align-items:flex-start;gap:10px;font-size:15.5px;line-height:1.55;color:${SOFT}`}>
                      <span style={`margin-top:4px;flex-shrink:0;color:${LINK}`}>
                        <Icon name="arrow-right" size={16} strokeWidth={2} />
                      </span>
                      {c}
                    </li>
                  ))}
                </ul>
                <p style={LEAD}>
                  The books are the one part that isn’t built from your words (Accounts, for India, the USA and Everywhere, beta). AI sets them up, the chart of accounts and which rows raise which drafts, but never their rules: debits equal credits, a posted entry is only ever reversed, and the database itself refuses to change one.
                </p>
                <MoreLink href="/features">See what Bike builds</MoreLink>
                <p style={LEAD}>No custom code for any company. The Ontology page reads it all back to you, so you can judge: is this how we run?</p>
              </div>
            </Split>
          </Band>
        </div>

        {/* 5. Why it costs little */}
        <div style={RULE}>
          <Band>
            <Split cols="420px">
              <div>
                <Num n={4} />
                <h2 style={H2}>Why it costs cents</h2>
                <div style="margin-top:24px;display:flex;flex-direction:column;gap:20px">
                  {CHEAP.map((c) => (
                    <div>
                      <h3 style="margin:0;font-size:18px;font-weight:600;color:#0F172B">{c.title}</h3>
                      <p style={`margin:6px 0 0;font-size:15.5px;line-height:1.6;color:${SOFT}`}>{c.text}</p>
                    </div>
                  ))}
                </div>
                <MoreLink href="/performance">And how fast it runs</MoreLink>
              </div>
              <BuildCost />
            </Split>
          </Band>
        </div>

        {/* 6. Why you can trust what it runs */}
        <div style={RULE}>
          <Band>
            <Num n={5} />
            <h2 style={H2}>Why you can trust what it runs</h2>
            <div style="margin-top:40px;display:grid;gap:20px;grid-template-columns:repeat(auto-fit,minmax(230px,1fr))">
              {TRUST.map(({ icon, title, text }) => (
                <Card style="display:flex;flex-direction:column;gap:8px">
                  <span style={`color:${LINK}`}>
                    <Icon name={icon} size={20} />
                  </span>
                  <h3 style="margin:0;font-size:17px;font-weight:600;color:#0F172B">{title}</h3>
                  <p style={`margin:0;font-size:15px;line-height:1.55;color:${SOFT}`}>{text}</p>
                </Card>
              ))}
            </div>
            <div style="margin-top:40px">
              <ShotGrid items={shots("ccApprove", "ccApply")} />
            </div>
            <MoreLink href="/security">How Bike keeps your data safe</MoreLink>
          </Band>
        </div>

        <StartFreeCta />
      </main>
    </SitePage>
  );
}

export const howItWorksRoutes: RouteDef[] = [{ method: "get", path: "/how-it-works", access: "root", handle: (c) => c.html(<HowItWorksPage />) }];
