// bikeapp.si/why-bike: why a growing company should run on Bike. Bike 1's page (hosted/components/landing/why-bike.tsx),
// word for word, in the dark look (F17). The industry lines are examples of what one can say, not customer stories.
import type { RouteDef } from "../../web/routes.ts";
import { Icon } from "../../web/icons.tsx";
import { Band, BuildCost, Card, DIM, LINK, MoreLink, PageIntro, SECOND, SOFT, Shot, ShotGrid, SitePage, StartFreeCta } from "./chrome.tsx";
import { SHOTS, shots } from "./shots.ts";

const CHOICES = [
  { title: "A big ERP", good: false, lines: ["Months to go live, with consultants", "Every change is a project", "Priced for giant companies"] },
  { title: "A pile of apps", good: false, lines: ["A subscription for every team", "Your data in a dozen places", "Spreadsheets holding it together"] },
  { title: "Bike", good: true, lines: ["One system, one login", "Takes the shape of your company", "Changes the day you need it to"] },
];

const INDUSTRIES = [
  { icon: "rocket", who: "Startup", line: "Track customer contracts and remind owners before they renew." },
  { icon: "graduation-cap", who: "School", line: "Add a transport fees desk for every bus route, with a late fee after 15 days." },
  { icon: "factory", who: "Factory", line: "Hold every dispatch for a quality check." },
  { icon: "stethoscope", who: "Clinic", line: "Keep a ward handover log for every shift." },
  { icon: "shopping-bag", who: "Store", line: "Refunds over $200 need the store manager." },
  { icon: "briefcase", who: "Agency", line: "Flag projects over 90% of their budget." },
];

const TOKENS: [string, string, boolean][] = [
  ["Build a new app", "Once, when you add it", true],
  ["Change a rule or an approval", "When you change how you work", true],
  ["Ask your data a question", "When you ask", true],
  ["Fill in a form, approve, move a step", "Every day, by everyone", false],
  ["A rule that passes work along, a reminder, the morning email", "Every day, by itself", false],
];

const ALSO = [
  { icon: "layers", title: "Same input, same result", text: "Rules run in Bike’s own engine, the same way every time, ready for your auditor. If the AI pauses, forms, approvals and rules keep going." },
  { icon: "lock", title: "Everyone sees their part", text: "Managers see their team’s work, everyone else their own, and Bike checks it on every read and write." },
  { icon: "scroll-text", title: "Every change on record", text: "Every change, by hand or by AI, and every rule that ran, is in the Audit log: who, what and when." },
];

const H2 = "margin:0;font-size:clamp(28px,3.4vw,38px);line-height:1.12;font-weight:700;letter-spacing:-.03em;color:#0F172B";
const LEAD = `margin:16px 0 0;font-size:17px;line-height:1.6;color:${SOFT}`;
const RULE = "border-top:1px solid #E3E6EA";
const CELL = "padding:12px 16px;border-bottom:1px solid #E3E6EA";
const HEAD = `padding:10px 16px;border-bottom:1px solid #E3E6EA;font-weight:600;font-size:14px;color:${DIM}`;

export function WhyBikePage() {
  return (
    <SitePage title="Why Bike · Bike" description="Why a growing company runs on Bike: one system that takes its shape, changes the day it needs to, and runs every day without AI.">
      <main>
        <PageIntro
          eyebrow="Why Bike"
          title={
            <>
              One system for how
              <br />
              <span style={SECOND}>your company works</span>
            </>
          }
        >
          Bike gives a growing company the depth of an ERP with the speed of an app. One system, one login, your data in one place.
        </PageIntro>

        <div style={RULE}>
          <Band>
            <h2 style={`${H2};text-align:center;max-width:none`}>No more choosing between a giant ERP and a pile of apps</h2>
            <div style="margin-top:40px;display:grid;gap:20px;grid-template-columns:repeat(auto-fit,minmax(260px,1fr))">
              {CHOICES.map((c) => (
                <Card style={c.good ? "border-color:#BBDDFF" : ""}>
                  <h3 style={`margin:0;font-size:19px;font-weight:600;color:${c.good ? LINK : "#0F172B"}`}>{c.title}</h3>
                  <ul style="margin:16px 0 0;padding:0;list-style:none;display:flex;flex-direction:column;gap:10px">
                    {c.lines.map((l) => (
                      <li style={`display:flex;align-items:flex-start;gap:10px;font-size:16px;color:${SOFT}`}>
                        <span style={`margin-top:3px;flex-shrink:0;color:${c.good ? LINK : DIM}`}>
                          <Icon name={c.good ? "check" : "x"} size={17} strokeWidth={2} />
                        </span>
                        {l}
                      </li>
                    ))}
                  </ul>
                </Card>
              ))}
            </div>
          </Band>
        </div>

        <div style={RULE}>
          <Band width={1088}>
            <div style="max-width:812px;margin:0 auto;text-align:center">
              <h2 style={H2}>Agents operate an ERP. Bike evolves it.</h2>
              <p style={LEAD}>
                Most “AI ERPs” put an agent on top of fixed modules: the system underneath never changes, and you pay for AI on every task. Bike uses AI to build and change the system itself. Once an app is built, it’s part of your ERP and runs on its own.
              </p>
            </div>
            <div style="margin-top:40px">
              <ShotGrid items={shots("ccDaily", "ccApprove")} />
            </div>
          </Band>
        </div>

        <div style={RULE}>
          <Band>
            <div style="max-width:760px;margin:0 auto;text-align:center">
              <span style={`display:inline-block;color:${LINK}`}>
                <Icon name="building-2" size={26} strokeWidth={1.6} />
              </span>
              <h2 style={`${H2};margin-top:12px`}>Fits any kind of company</h2>
              <p style={LEAD}>
                Tell Bike how yours works, or upload your write-up, policies and an export, and it shapes itself to you: your records, your steps, your rules. A few things you could say:
              </p>
            </div>
            <div style="margin-top:40px;display:grid;gap:16px;grid-template-columns:repeat(auto-fit,minmax(280px,1fr))">
              {INDUSTRIES.map(({ icon, who, line }) => (
                <Card style="display:flex;flex-direction:column;gap:8px;padding:20px">
                  <span style={`display:inline-flex;align-items:center;gap:8px;font-size:14px;font-weight:500;color:${DIM}`}>
                    <span style={`color:${LINK};display:inline-flex`}>
                      <Icon name={icon} size={16} />
                    </span>
                    {who}
                  </span>
                  <p style="margin:0;font-size:16.5px;line-height:1.5;color:#0F172B">“{line}”</p>
                </Card>
              ))}
            </div>
            <div style="max-width:1040px;margin:48px auto 0">
              <Shot src="plan.png" alt="From a company's write-up, policies and an export, Bike plans its apps in order, with the data each brings in" />
            </div>
            <div style="text-align:center">
              <MoreLink href="/how-it-works">How Bike fits your company</MoreLink>
            </div>
          </Band>
        </div>

        <div style={RULE}>
          <Band style="text-align:center">
            <div style="max-width:860px;margin:0 auto">
              <span style={`display:inline-block;color:${LINK}`}>
                <Icon name="eye" size={26} strokeWidth={1.6} />
              </span>
              <h2 style={`${H2};margin-top:12px`}>Change it the day you need to</h2>
              <p style={LEAD}>
                Say what should change: “Expenses over $5,000 also need Lena’s approval.” Bike shows the change, what it does to today’s records, and how it will read, and nothing is live until you click Apply, or, if you allow it, say yes in your own AI. Your work keeps running while you change it.
              </p>
            </div>
            <div style="max-width:1040px;margin:40px auto 0;text-align:left">
              <Shot src="preview.png" alt="Customize: a legal review for contracts over $50,000, shown as five changes with where each lands, and the app as it will work, with what's new and what changes marked, before Apply" />
            </div>
            <MoreLink href="/features">See every way to change it</MoreLink>
          </Band>
        </div>

        <div style={RULE}>
          <Band>
            <div style="display:grid;gap:40px;align-items:center;grid-template-columns:repeat(auto-fit,minmax(min(100%,420px),1fr))">
              <div>
                <h2 style={H2}>AI builds it. Your daily work doesn’t need it.</h2>
                <div style="margin-top:24px;overflow-x:auto;border:1px solid #E3E6EA;border-radius:14px;background:#FFFFFF">
                  <table style="width:100%;border-collapse:collapse;text-align:left">
                    <thead>
                      <tr>
                        <th style={HEAD}>What happens</th>
                        <th style={HEAD}>How often</th>
                        <th style={HEAD}>Uses AI?</th>
                      </tr>
                    </thead>
                    <tbody>
                      {TOKENS.map(([what, when, ai]) => (
                        <tr style="font-size:15.5px">
                          <td style={`${CELL};color:#0F172B`}>{what}</td>
                          <td style={`${CELL};color:${SOFT}`}>{when}</td>
                          <td style={`${CELL};font-weight:500;color:${ai ? "#0F172B" : LINK}`}>{ai ? "Yes" : "No"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <p style={LEAD}>
                  Your AI cost follows how often you change your company, not how much business you do. Building a sales CRM from a write-up and the old CRM’s exports cost $0.15 in AI.
                </p>
                <MoreLink href="/how-it-works">How Bike uses AI</MoreLink>
              </div>
              <BuildCost />
            </div>
          </Band>
        </div>

        <div style={RULE}>
          <Band>
            <div style="display:grid;gap:32px;grid-template-columns:repeat(auto-fit,minmax(280px,1fr))">
              {ALSO.map(({ icon, title, text }) => (
                <div style="display:flex;flex-direction:column;gap:10px">
                  <span style={`color:${LINK}`}>
                    <Icon name={icon} size={22} strokeWidth={1.7} />
                  </span>
                  <h3 style="margin:0;font-size:21px;font-weight:600;letter-spacing:-.01em;color:#0F172B">{title}</h3>
                  <p style={`margin:0;font-size:16px;line-height:1.6;color:${SOFT}`}>{text}</p>
                </div>
              ))}
            </div>
            <div style="margin-top:40px;display:grid;gap:32px;grid-template-columns:repeat(auto-fit,minmax(min(100%,420px),1fr))">
              <figure style="margin:0;display:flex;flex-direction:column;gap:12px">
                <Shot {...SHOTS.employee} />
                <figcaption style={`font-size:15px;color:${DIM}`}>Maya sees her own requests, and only the apps she works in.</figcaption>
              </figure>
              <figure style="margin:0;display:flex;flex-direction:column;gap:12px">
                <Shot {...SHOTS.audit} />
                <figcaption style={`font-size:15px;color:${DIM}`}>The Audit log: who or which rule changed what, and when.</figcaption>
              </figure>
            </div>
          </Band>
        </div>

        <StartFreeCta />
      </main>
    </SitePage>
  );
}

export const whyBikeRoutes: RouteDef[] = [{ method: "get", path: "/why-bike", access: "root", handle: (c) => c.html(<WhyBikePage />) }];
