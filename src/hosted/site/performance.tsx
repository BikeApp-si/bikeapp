// bikeapp.si/performance: Bike's everyday actions timed on a test company of 10,000 and of 100,000 records. Bike 1's
// page (hosted/components/landing/performance.tsx) in the dark look (F17). Every number is [measured] until Freewheel's
// benchmarks run (Dec 7): Bike 1's numbers aren't Freewheel's. When they run, put them back here with Bike 1's chart.
import type { RouteDef } from "../../web/routes.ts";
import { Band, Card, DIM, MoreLink, PageIntro, SECOND, SOFT, ShotGrid, SitePage, StartFreeCta } from "./chrome.tsx";
import { shots } from "./shots.ts";

type Action = { name: string; who: string };

// The everyday actions timed, and who does each.
export const ACTIONS: Action[] = [
  { name: "Open a list of purchases", who: "Admin" },
  { name: "Filter the list", who: "Admin" },
  { name: "Sort the list by total", who: "Admin" },
  { name: "Open your own expenses", who: "Employee" },
  { name: "Open your team's candidates", who: "Manager" },
  { name: "Open a record", who: "Admin" },
  { name: "Save a record (rules run)", who: "Employee" },
  { name: "Edit a line (total recomputed)", who: "Admin" },
  { name: "Move a record to its next step", who: "Admin" },
  { name: "Waiting on me", who: "Manager" },
  { name: "Sidebar counts", who: "Approver" },
  { name: "Run a report", who: "Admin" },
];

const BACKGROUND = ["The morning email, for 200 people", "The daily date rules", "A rule's 90-day preview"];

// Until Freewheel's benchmarks run.
const M = "[measured]";

const H2 = "margin:0;font-size:clamp(26px,3vw,34px);line-height:1.15;font-weight:700;letter-spacing:-.025em;color:#0F172B";
const SUB = `margin:8px 0 0;max-width:760px;font-size:16.5px;line-height:1.6;color:${SOFT}`;
const BIG = "font-size:30px;font-weight:600;letter-spacing:-.02em;color:#0F172B";
const SMALL = `margin-top:6px;font-size:14.5px;line-height:1.45;color:${SOFT}`;

const TH = `padding:8px 10px;border-bottom:1px solid #E3E6EA;font-weight:600;color:${DIM}`;
const TD = "padding:8px 10px;border-bottom:1px solid #E3E6EA";
const NUM = `${TD};text-align:right;font-variant-numeric:tabular-nums`;

export function PerformancePage() {
  return (
    <SitePage title="Performance · Bike" description="Bike's everyday actions timed on a company of 10,000 and of 100,000 records: [measured].">
      <main>
        <PageIntro
          eyebrow="Performance"
          title={
            <>
              Built to stay fast
              <br />
              <span style={SECOND}>as your company grows</span>
            </>
          }
        >
          We grow a test company tenfold, from 10,000 to 100,000 records, and time what people do every day. [measured]
        </PageIntro>

        <Band width={1088} style="padding-top:64px">
          <div style="display:grid;gap:14px;grid-template-columns:repeat(auto-fit,minmax(220px,1fr))">
            {[
              [M, "records in the test company: purchases, expenses, contracts, candidates, time off"],
              [M, "everyday actions answer in under 100 ms at 100,000 records"],
              [M, "actions ask the database exactly as much at 100,000 records as at 10,000"],
              [M, "to save a record and run its rules, at either size"],
            ].map(([big, text]) => (
              <Card style="padding:18px">
                <div style={BIG}>{big}</div>
                <div style={SMALL}>{text}</div>
              </Card>
            ))}
          </div>
        </Band>

        <Band width={1088} style="padding-top:8px">
          <h2 style={H2}>Everyday actions, at 10,000 and 100,000 records</h2>
          <p style={SUB}>Median time for each action, in milliseconds.</p>
          <Card style="margin-top:20px;padding:22px 22px 14px">
            <div style="overflow-x:auto">
              <table style={`width:100%;border-collapse:collapse;text-align:left;font-size:14.5px;color:${SOFT}`}>
                <thead>
                  <tr>
                    {["Action", "Who", "10,000 records", "100,000 records", "Slowest 1 in 20, at 100,000"].map((h, i) => (
                      <th style={`${TH}${i > 1 ? ";text-align:right" : ""}`}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {ACTIONS.map((a) => (
                    <tr>
                      <td style={TD}>{a.name}</td>
                      <td style={TD}>{a.who}</td>
                      <td style={NUM}>{M}</td>
                      <td style={NUM}>{M}</td>
                      <td style={NUM}>{M}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </Band>

        <Band width={1088} style="padding-top:8px">
          <h2 style={H2}>Why it stays flat</h2>
          <p style={SUB}>
            For most actions, Bike's engine asks the database the same few questions however big the company is: a screen of 100 records takes {M} queries at 10,000 records and {M} at 100,000. The data grows; the work per action doesn't.
          </p>
          <MoreLink href="/how-it-works">How Bike’s kernel works</MoreLink>
          <div style="margin-top:20px;display:grid;gap:16px;grid-template-columns:repeat(auto-fit,minmax(300px,1fr))">
            <Card>
              <h3 style="margin:0;font-size:19px;font-weight:600;color:#0F172B">Every access checked, every time</h3>
              <p style={`margin:6px 0 0;font-size:15.5px;line-height:1.6;color:${SOFT}`}>These times include Bike checking who may see each record on every read: a manager sees their team's, an employee their own.</p>
            </Card>
            <Card>
              <h3 style="margin:0;font-size:19px;font-weight:600;color:#0F172B">Rules run inside the save</h3>
              <p style={`margin:6px 0 0;font-size:15.5px;line-height:1.6;color:${SOFT}`}>Saving a record runs its rules, recomputes totals and writes the Audit log, in one step, in {M}.</p>
            </Card>
          </div>
        </Band>

        <Band width={1088} style="padding-top:8px">
          <h2 style={H2}>Background work stays quick too</h2>
          <p style={SUB}>What Bike does on its own each day, and the preview an admin sees before saving a rule, for the whole company of 100,000 records.</p>
          <div style="margin-top:20px;display:grid;gap:16px;grid-template-columns:repeat(auto-fit,minmax(240px,1fr))">
            {BACKGROUND.map((b) => (
              <Card style="padding:18px">
                <div style={BIG}>{M}</div>
                <div style={SMALL}>
                  {b} ({M} at 10,000 records)
                </div>
              </Card>
            ))}
          </div>
        </Band>

        <Band width={1088} style="padding-top:8px">
          <ShotGrid items={shots("table", "ccDaily")} />
        </Band>

        <Band width={1088} style="padding-top:8px;padding-bottom:96px">
          <Card style={`padding:22px;font-size:14.5px;line-height:1.6;color:${SOFT}`}>
            <b style="color:#0F172B">How we measured.</b> [measured: the test company, each action's runs, the machine and the day.] Times are the median, as Bike's engine sees them; your browser and network add their own. Bike is in a pilot: larger companies and many companies working at once haven't been tested yet.
          </Card>
        </Band>

        <StartFreeCta />
      </main>
    </SitePage>
  );
}

export const performanceRoutes: RouteDef[] = [{ method: "get", path: "/performance", access: "root", handle: (c) => c.html(<PerformancePage />) }];
