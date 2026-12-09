// bikeapp.si/minimum-ai: Bike is built to run with minimum AI every day, so a company's AI bill stays small, and it
// works with no AI at all (Dec 9). Linked from the home page's first fold ("Works great with no AI, too.").
// Every line here is true of the product today: AI builds and changes; Bike's engine runs the day.
import type { RouteDef } from "../../web/routes.ts";
import { Band, Card, DIM, MoreLink, PageIntro, SECOND, SOFT, ShotGrid, SitePage, StartFreeCta } from "./chrome.tsx";
import { shots } from "./shots.ts";

// What a person does, and whether Bike's AI takes part.
export const USES: [string, string, boolean][] = [
  ["Build a new app from how you work", "Once, about $0.15 and 40 seconds an app", true],
  ["Change an app, a rule or an approval in plain words", "When you change how you work", true],
  ["Ask your data a question in Chats", "When you ask", true],
  ["A dashboard’s summary", "When you click Refresh summary", true],
  ["Fill in a form, approve, move a step", "Never", false],
  ["Edit in the table or on a board, search, filter, saved views", "Never", false],
  ["Rules that pass work along, reminders, the morning email", "Never", false],
  ["The numbers in reports and dashboards", "Never: Bike’s engine works out every one", false],
  ["The books: invoices, payments, journals, closing a month", "Never", false],
  ["Add a ready app set (beta)", "Never", false],
  ["The Audit log and Undo", "Never", false],
];

const WAYS = [
  { title: "Work by point and click", text: "Forms, tables, boards and approvals are Bike’s own screens. Your team can work all day in them and the AI bill doesn’t move." },
  { title: "Save a report, don’t ask again", text: "Ask once, then save the report or put it on a dashboard. Its numbers stay up to date with no AI: Bike’s engine works them out each time you open it." },
  { title: "Let rules do the routine", text: "A rule is written once, from your words, and then runs on Bike’s engine every time, the same way, with no AI." },
  { title: "Build in an afternoon, then stop", text: "Most of the AI goes into building and shaping your apps. After that, AI is only for the changes you decide to make." },
];

const H2 = "margin:0;font-size:clamp(26px,3vw,34px);line-height:1.15;font-weight:700;letter-spacing:-.025em;color:#0F172B";
const SUB = `margin:8px 0 0;max-width:760px;font-size:16.5px;line-height:1.6;color:${SOFT}`;
const BIG = "font-size:30px;font-weight:600;letter-spacing:-.02em;color:#0F172B";
const SMALL = `margin-top:6px;font-size:14.5px;line-height:1.45;color:${SOFT}`;
const TH = `padding:8px 10px;border-bottom:1px solid #E3E6EA;font-weight:600;color:${DIM}`;
const TD = "padding:10px;border-bottom:1px solid #E3E6EA";

export function MinimumAiPage() {
  return (
    <SitePage title="Minimum AI · Bike" description="Bike is built to run with minimum AI every day, so your AI bill stays small. AI builds and changes your apps; Bike’s own engine runs the day, and it works just as well with no AI.">
      <main>
        <PageIntro
          eyebrow="Minimum AI"
          title={
            <>
              Built to run with minimum AI.
              <br />
              <span style={SECOND}>Keep your AI bill small.</span>
            </>
          }
        >
          AI builds Bike and changes it when you ask. Everyday work runs on Bike’s own engine, by point and click, so your AI bill stays at zero or near it. And Bike works just as well with no AI at all.
        </PageIntro>

        <Band width={1088} style="padding-top:64px">
          <div style="display:grid;gap:14px;grid-template-columns:repeat(auto-fit,minmax(220px,1fr))">
            {[
              ["$0.15", "of AI and about 40 seconds to build an app, once"],
              ["No AI", "to fill in a form, approve, move a step, or run a rule"],
              ["Near zero", "AI a month when your team works by point and click"],
              ["Keeps going", "if the AI is down or a month’s credits run out"],
            ].map(([big, text]) => (
              <Card style="padding:18px">
                <div style={BIG}>{big}</div>
                <div style={SMALL}>{text}</div>
              </Card>
            ))}
          </div>
        </Band>

        <Band width={1088} style="padding-top:8px">
          <h2 style={H2}>Where AI is used, and where it isn’t</h2>
          <p style={SUB}>AI is for building and changing. Everything your team does every day runs without it.</p>
          <Card style="margin-top:20px;padding:22px 22px 14px">
            <div style="overflow-x:auto">
              <table style={`width:100%;border-collapse:collapse;text-align:left;font-size:15px;color:${SOFT}`}>
                <thead>
                  <tr>
                    {["What you do", "Uses AI", "When"].map((h) => (
                      <th style={TH}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {USES.map(([what, when, ai]) => (
                    <tr>
                      <td style={TD}>{what}</td>
                      <td style={`${TD};font-weight:600;color:${ai ? "#1673D1" : "#18794E"}`}>{ai ? "Yes" : "No"}</td>
                      <td style={TD}>{when}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </Band>

        <Band width={1088} style="padding-top:8px">
          <h2 style={H2}>How to keep your AI bill at zero or near it</h2>
          <div style="margin-top:20px;display:grid;gap:16px;grid-template-columns:repeat(auto-fit,minmax(240px,1fr))">
            {WAYS.map((w) => (
              <Card>
                <h3 style="margin:0;font-size:19px;font-weight:600;color:#0F172B">{w.title}</h3>
                <p style={`margin:6px 0 0;font-size:15.5px;line-height:1.6;color:${SOFT}`}>{w.text}</p>
              </Card>
            ))}
          </div>
        </Band>

        <Band width={1088} style="padding-top:8px">
          <h2 style={H2}>Works just as well with no AI</h2>
          <p style={SUB}>
            Prefer to run every day without AI agents? Bike doesn’t need them. If the AI is down, or a month’s credits run out, forms, approvals, rules, reminders, emails, reports and the books keep going as usual. Only building new things waits until the AI is back.
          </p>
          <MoreLink href="/how-it-works">How Bike’s engine runs your apps</MoreLink>
          <div style="margin-top:28px">
            <ShotGrid items={shots("form", "board")} />
          </div>
        </Band>

        <Band width={1088} style="padding-top:8px;padding-bottom:96px">
          <p style={SUB}>
            See what’s included in a plan on <a href="/pricing" style="font-weight:600">Pricing</a>.
          </p>
        </Band>

        <StartFreeCta />
      </main>
    </SitePage>
  );
}

export const minimumAiRoutes: RouteDef[] = [{ method: "get", path: "/minimum-ai", access: "root", handle: (c) => c.html(<MinimumAiPage />) }];
