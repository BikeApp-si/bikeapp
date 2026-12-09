// /apps (Bike 1's hosted/components/landing/apps-page.tsx and app-gallery.tsx's AppGrid): where Bike is going, more
// than what it does today. Features says what's there now; the last section here says plainly that Bike is early and
// in a pilot.
import { CAP_COLOR_ORDER, CAP_COLORS } from "../../lib/cap-colors.ts";
import { Icon } from "../../web/icons.tsx";
import type { RouteDef } from "../../web/routes.ts";
import { listedSets } from "../gallery/list.ts";
import { LINK, MoreLink, PageIntro, PANEL, SECOND, Shot, ShotGrid, SitePage, SOFT, StartFreeCta, TEXT } from "./chrome.tsx";
import { shots } from "./shots.ts";

const LINE = "#E3E6EA";
const colorAt = (i: number) => CAP_COLORS[CAP_COLOR_ORDER[i % CAP_COLOR_ORDER.length]!];

// The apps a company runs on, as Bike builds them today. Only what Bike can build now: no payroll, website, marketing
// or point of sale. The books are Bike's built-in Accounts, not an app it builds, so they aren't here.
const APPS: [string, string][] = [
  ["Expenses", "receipt"],
  ["Invoices and payments", "receipt-text"],
  ["Budgets", "piggy-bank"],
  ["Purchase approvals", "badge-check"],
  ["CRM", "handshake"],
  ["Quotes and orders", "clipboard-list"],
  ["Contracts and renewals", "file-signature"],
  ["Customer onboarding", "user-plus"],
  ["Employees", "users"],
  ["Recruitment", "user-search"],
  ["Onboarding", "list-checks"],
  ["Time off", "calendar-days"],
  ["Appraisals", "star"],
  ["Training", "graduation-cap"],
  ["Purchasing", "shopping-cart"],
  ["Vendors", "store"],
  ["Maintenance", "wrench"],
  ["Quality checks", "clipboard-check"],
  ["Fleet", "truck"],
  ["IT assets", "laptop"],
  ["Projects", "folder-kanban"],
  ["Timesheets", "clock"],
  ["Helpdesk", "life-buoy"],
  ["Client requests", "inbox"],
];

// The grid of apps; more: ends with the way to the Apps page (as Bike 1's home page had it).
export function AppGrid({ more }: { more?: boolean }) {
  return (
    <ul style="margin:40px 0 0;padding:0;list-style:none;display:grid;grid-template-columns:repeat(auto-fill,minmax(200px,1fr));gap:36px 24px">
      {APPS.map(([name, icon], i) => (
        <li style={`display:flex;align-items:center;gap:8px;font-size:15px;color:${TEXT}`}>
          <Icon name={icon} size={20} strokeWidth={1.8} color={colorAt(i)} />
          {name}
        </li>
      ))}
      {more ? (
        <li>
          <a href="/apps" style={`display:flex;align-items:center;gap:8px;font-size:15px;font-weight:500;color:${LINK}`}>
            <Icon name="plus" size={20} strokeWidth={2} />
            Many more
          </a>
        </li>
      ) : null}
    </ul>
  );
}

const WAYS: [string, string][] = [
  ["Pick from the modules on offer", "Describe the one you need"],
  ["Change your process to fit the software", "The software follows your steps and approvals"],
  ["Pay consultants for every change", "Say what should change, in plain words"],
  ["Wait for the vendor’s roadmap", "Add it the day you need it"],
];

const UNUSUAL = [
  "A ward handover log for every shift",
  "Lab samples tracked from collection to result",
  "Equipment loans, with a reminder when one is overdue",
  "A complaints register that needs a manager’s sign-off",
  "Site safety checks that hold the next step until they’re done",
  "Scholarship applications, with a committee’s approvals",
];

const INDUSTRIES = [
  { icon: "graduation-cap", name: "Schools", apps: "Admissions, fees and dues, attendance, exams and report cards, transport, staff leave", say: "Add a late fee after 15 days, and tell the class teacher." },
  { icon: "stethoscope", name: "Clinics and hospitals", apps: "Patient intake, shift handovers, equipment servicing, staff licences", say: "Remind me 30 days before any licence expires." },
  { icon: "factory", name: "Manufacturing", apps: "Quality checks, dispatch, machine maintenance, purchase requests", say: "Hold every dispatch until quality signs off." },
  { icon: "store", name: "Retail", apps: "Refunds, stock requests, store audits, supplier orders", say: "Refunds over $200 need the store manager." },
  { icon: "building-2", name: "Agencies and professional firms", apps: "Projects, timesheets, client requests, contracts and renewals", say: "Flag projects over 90% of their budget." },
  { icon: "hand-heart", name: "Non-profits", apps: "Grants, volunteers, donor follow-ups, program reports", say: "Tell the program lead when a grant report is due." },
  { icon: "hard-hat", name: "Construction and field services", apps: "Site checks, job requests, subcontractors, permits", say: "A job can’t close without its photos." },
  { icon: "truck", name: "Logistics", apps: "Fleet, driver documents, deliveries and exceptions", say: "Warn me before any driver’s permit expires." },
  { icon: "boxes", name: "Yours", apps: "Whatever your organization does, in the words you use for it", say: "Here’s how we work. Build it." },
];

const H2 = "margin:0;font-size:clamp(28px,3.6vw,36px);line-height:1.12;font-weight:600;letter-spacing:-.025em;color:#0F172B";
const P = `margin:16px 0 0;max-width:720px;font-size:17px;line-height:1.6;color:${SOFT}`;
const WRAP = "max-width:1120px;margin:0 auto;padding:80px 24px";
const RULED = `border-top:1px solid ${LINE};border-bottom:1px solid ${LINE}`;

function Ways({ title, now }: { title: string; now: boolean }) {
  return (
    <div style={`padding:24px;border-radius:14px;background:${PANEL};border:1px solid ${now ? "#BBDDFF" : LINE}`}>
      <h3 style={`margin:0;font-size:19px;font-weight:600;color:${now ? LINK : "#0F172B"}`}>{title}</h3>
      <ul style="margin:16px 0 0;padding:0;list-style:none;display:flex;flex-direction:column;gap:12px">
        {WAYS.map(([old, change]) => (
          <li style={`display:flex;align-items:flex-start;gap:10px;font-size:16px;line-height:1.5;color:${SOFT}`}>
            <span style="margin-top:3px;flex-shrink:0;display:inline-flex">
              <Icon name={now ? "check" : "x"} size={17} strokeWidth={2} color={now ? LINK : "#62748E"} />
            </span>
            {now ? change : old}
          </li>
        ))}
      </ul>
    </div>
  );
}

// gallery: whether the gallery has a listed set (G2).
export function AppsPage({ gallery }: { gallery: boolean }) {
  return (
    <SitePage
      title="Apps · Bike"
      description="Stop changing how you work to fit the modules you bought. Describe how your organization works, and Bike takes its shape, for schools, clinics, factories and any other kind of organization."
    >
      <main>
        <PageIntro
          eyebrow="Apps"
          title={
            <>
              Every other software gives you a list of features.
              <br />
              <span style={SECOND}>Bike asks how you work.</span>
            </>
          }
        >
          Companies have spent years bending how they work to fit the modules they bought. Bike turns that around: describe how your organization works, and the software takes its shape.
        </PageIntro>

        <section style={RULED}>
          <div style={WRAP}>
            <h2 style={`${H2};text-align:center`}>The limit used to be the vendor’s list. Now it’s your imagination.</h2>
            <div style="margin-top:40px;display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,420px),1fr));gap:20px">
              <Ways title="The old way" now={false} />
              <Ways title="With Bike" now />
            </div>
          </div>
        </section>

        <section aria-labelledby="start" style={WRAP}>
          <h2 id="start" style={H2}>
            Start with these. Don’t stop there.
          </h2>
          <p style={P}>These are the apps people ask for first. They’re starting points, not a menu: each one is shaped by how you describe it.</p>
          <AppGrid />
        </section>

        <section style={RULED}>
          <div style={WRAP}>
            <h2 style={H2}>If you can describe it, Bike is built to run it</h2>
            <p style={P}>No vendor ships a module for the way your organization does things. You shouldn’t need one to.</p>
            <ul style="margin:32px 0 0;padding:0;list-style:none;display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,420px),1fr));gap:12px 32px">
              {UNUSUAL.map((u) => (
                <li style={`padding:12px 0;border-bottom:1px solid ${LINE};font-size:16.5px;color:${TEXT}`}>{u}</li>
              ))}
            </ul>
            <div style="max-width:1040px;margin:48px auto 0">
              <Shot src="plan.png" alt="Bike reads how a company works and plans its apps in order, with the data each brings in" />
            </div>
            <div style="max-width:1040px;margin:28px auto 0">
              <ShotGrid items={shots("ccPlan", "ccCheck")} />
            </div>
          </div>
        </section>

        <section aria-labelledby="industries" style={WRAP}>
          <h2 id="industries" style={H2}>
            For any kind of organization
          </h2>
          <p style={P}>A school and a factory have little in common. In Bike they don’t have to share anything but the engine underneath.</p>
          <div style="margin-top:40px;display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,300px),1fr));gap:20px">
            {INDUSTRIES.map(({ icon, name, apps, say }, i) => (
              <div class="card" style={`display:flex;flex-direction:column;gap:10px;padding:24px;border:1px solid ${LINE};border-radius:14px;background:${PANEL}`}>
                <Icon name={icon} size={22} strokeWidth={1.8} color={colorAt(i)} />
                <h3 style="margin:0;font-size:19px;font-weight:600;color:#0F172B">{name}</h3>
                <p style={`margin:0;font-size:15.5px;line-height:1.55;color:${SOFT}`}>{apps}</p>
                <p style={`margin:auto 0 0;padding-top:4px;font-size:15.5px;line-height:1.55;color:${TEXT}`}>“{say}”</p>
              </div>
            ))}
          </div>
          {/* G2: the gallery, once it has a set. */}
          {gallery ? <MoreLink href="/gallery">Start from a ready-made app set</MoreLink> : null}
        </section>

        <section style={RULED}>
          <div style={WRAP}>
            <div style="max-width:760px;margin:0 auto;text-align:center">
              <h2 style={H2}>Software that keeps changing with you</h2>
              <p style={`${P};max-width:none`}>
                A new rule, a new team, a new line of business: your organization never stops changing, and now its software doesn’t either. Say what should change, see what it will do, and apply it while your work keeps running.
              </p>
            </div>
            <div style="max-width:1040px;margin:40px auto 0">
              <Shot src="preview.png" alt="Customize: a change in plain words, shown with what it changes and where, and the app as it will work, with what's new and what changes marked, before Apply" />
            </div>
            <div style="max-width:1040px;margin:28px auto 0">
              <ShotGrid items={shots("ccCustomize", "ccApply")} />
            </div>
          </div>
        </section>

        <section style="max-width:760px;margin:0 auto;padding:80px 24px;text-align:center">
          <h2 style="margin:0;font-size:24px;font-weight:600;letter-spacing:-.01em;color:#0F172B">This is where we’re heading</h2>
          <p style={`margin:12px 0 0;font-size:16.5px;line-height:1.6;color:${SOFT}`}>
            Bike is in early development and running a pilot, so some of this page is ready today and some is still being built. The <a href="/features">Features page</a> says what’s there now.
          </p>
        </section>

        <StartFreeCta />
      </main>
    </SitePage>
  );
}

export const appsRoutes: RouteDef[] = [{ method: "get", path: "/apps", access: "root", handle: (c) => c.html(<AppsPage gallery={listedSets().length > 0} />) }];
