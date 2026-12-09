// bikeapp.si/performance: Bike's everyday actions timed on one sheet of 10 million rows. Bike 1's
// page (hosted/components/landing/performance.tsx) in the dark look (F17), with Freewheel's own measures (G4, Dec 9).
import type { RouteDef } from "../../web/routes.ts";
import { Band, Card, DIM, MoreLink, PageIntro, SECOND, SOFT, ShotGrid, SitePage, StartFreeCta } from "./chrome.tsx";
import { shots } from "./shots.ts";

// Each everyday action, timed for someone who sees every row and for someone who sees only their own (ms, the middle
// of 7 runs). From docs/measures.md (G4, Dec 9): one sheet of 10 million rows, under row security.
type Action = { name: string; every: number; own: number };
export const ACTIONS: Action[] = [
  { name: "Open the table: the first 100 rows, the count and the sums", every: 31, own: 32 },
  { name: "Scroll: the next 100 rows", every: 28, own: 27 },
  { name: "Sort by an amount, high to low", every: 32, own: 33 },
  { name: "Sort by a date", every: 32, own: 32 },
  { name: "Sort by a customer's name", every: 12, own: 13 },
  { name: "Sort by step", every: 32, own: 33 },
  { name: "Search for a word in many rows", every: 64, own: 57 },
  { name: "Search for one row", every: 71, own: 71 },
  { name: "Filter to one step", every: 31, own: 32 },
  { name: "Filter to one person", every: 34, own: 31 },
  { name: "Group by step, with counts and sums", every: 37, own: 32 },
  { name: "Group by person", every: 43, own: 34 },
  { name: "Group by month", every: 34, own: 428 },
  { name: "A board: five columns of 25 cards", every: 63, own: 66 },
];

const H2 = "margin:0;font-size:clamp(26px,3vw,34px);line-height:1.15;font-weight:700;letter-spacing:-.025em;color:#0F172B";
const SUB = `margin:8px 0 0;max-width:760px;font-size:16.5px;line-height:1.6;color:${SOFT}`;
const BIG = "font-size:30px;font-weight:600;letter-spacing:-.02em;color:#0F172B";
const SMALL = `margin-top:6px;font-size:14.5px;line-height:1.45;color:${SOFT}`;

const TH = `padding:8px 10px;border-bottom:1px solid #E3E6EA;font-weight:600;color:${DIM}`;
const TD = "padding:8px 10px;border-bottom:1px solid #E3E6EA";
const NUM = `${TD};text-align:right;font-variant-numeric:tabular-nums`;
const ms = (n: number) => (n > 100 ? <b style="color:#0F172B">{n} ms</b> : `${n} ms`);

export function PerformancePage() {
  return (
    <SitePage title="Performance · Bike" description="Bike's everyday actions timed on one sheet of 10 million rows: 39 of 40 answer in under 100 ms.">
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
          We filled one sheet with 10 million rows and timed what people do every day: as a manager who sees every row, and as someone who sees only their own.
        </PageIntro>

        <Band width={1088} style="padding-top:64px">
          <div style="display:grid;gap:14px;grid-template-columns:repeat(auto-fit,minmax(220px,1fr))">
            {[
              ["10 million", "rows on one sheet: deals with a customer, a company, an amount, a date, an owner and a step"],
              ["39 of 40", "everyday actions answer in under 100 ms"],
              ["3.6 ms", "to change a cell, with its checks and the Audit log entry"],
              ["2.6 ms", "to open a record"],
            ].map(([big, text]) => (
              <Card style="padding:18px">
                <div style={BIG}>{big}</div>
                <div style={SMALL}>{text}</div>
              </Card>
            ))}
          </div>
        </Band>

        <Band width={1088} style="padding-top:8px">
          <h2 style={H2}>Everyday actions, on 10 million rows</h2>
          <p style={SUB}>Median time for each action, in milliseconds.</p>
          <Card style="margin-top:20px;padding:22px 22px 14px">
            <div style="overflow-x:auto">
              <table style={`width:100%;border-collapse:collapse;text-align:left;font-size:14.5px;color:${SOFT}`}>
                <thead>
                  <tr>
                    {["Action", "Sees every row", "Sees only their own"].map((h, i) => (
                      <th style={`${TH}${i > 0 ? ";text-align:right" : ""}`}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {ACTIONS.map((a) => (
                    <tr>
                      <td style={TD}>{a.name}</td>
                      <td style={NUM}>{ms(a.every)}</td>
                      <td style={NUM}>{ms(a.own)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
          <p style={SUB}>
            The one over 100 ms: grouping by month as someone who sees only their own rows. The first month's heading needs an exact count of their rows among everyone's in that month, and Postgres checks each row's owner to count it. We're working on it.
          </p>
        </Band>

        <Band width={1088} style="padding-top:8px">
          <h2 style={H2}>Why it stays flat</h2>
          <p style={SUB}>
            Bike reads 100 rows at a time, and the next 100 as you scroll. Every sort and filter reads straight from an index, groups and board columns are counted in the database, and past 10,000 rows a count is shown as "about". The data grows; the work per action doesn't.
          </p>
          <MoreLink href="/how-it-works">How Bike’s kernel works</MoreLink>
          <div style="margin-top:20px;display:grid;gap:16px;grid-template-columns:repeat(auto-fit,minmax(300px,1fr))">
            <Card>
              <h3 style="margin:0;font-size:19px;font-weight:600;color:#0F172B">Every access checked, every time</h3>
              <p style={`margin:6px 0 0;font-size:15.5px;line-height:1.6;color:${SOFT}`}>These times include Bike and Postgres checking who may see each row on every read: the manager sees every row, the owner the 1 in 19 that are theirs.</p>
            </Card>
            <Card>
              <h3 style="margin:0;font-size:19px;font-weight:600;color:#0F172B">Rules run inside the save</h3>
              <p style={`margin:6px 0 0;font-size:15.5px;line-height:1.6;color:${SOFT}`}>Changing a cell checks it, recomputes, runs its rules and writes the Audit log in one step.</p>
            </Card>
          </div>
        </Band>

        <Band width={1088} style="padding-top:8px">
          <ShotGrid items={shots("table", "ccDaily")} />
        </Band>

        <Band width={1088} style="padding-top:8px;padding-bottom:96px">
          <Card style={`padding:22px;font-size:14.5px;line-height:1.6;color:${SOFT}`}>
            <b style="color:#0F172B">How we measured.</b> On December 9, 2026: one sheet of 10,000,000 deals on Postgres 17 on an Apple M4 Max. Each action ran once to warm up, then 7 times; the table shows the middle time. Times are Bike's engine's whole read or write, under row security; your browser and network add their own. Not yet measured: many people at once, a cold start, and sheets whose computed columns read other rows.
          </Card>
        </Band>

        <StartFreeCta />
      </main>
    </SitePage>
  );
}

export const performanceRoutes: RouteDef[] = [{ method: "get", path: "/performance", access: "root", handle: (c) => c.html(<PerformancePage />) }];
