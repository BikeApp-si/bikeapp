// bikeapp.si/pricing (Bike 1's pricing page and its plans, F17): per person a month, in dollars (since Dec 8 the page
// shows the Everywhere prices only; the India tab is gone); a
// 30-day trial; and what the page has to say: AI is for setting Bike up and changing it, so the AI to start is
// included and refilled each month. Drawn on the server: where you are (India or Everywhere) and who it's for are
// plain links (?region=, ?for=), so the page works with no script.
import type { Child } from "hono/jsx";
import type { RouteDef } from "../../web/routes.ts";
import { Icon } from "../../web/icons.tsx";
import { CREDITS, n, plansFor, SELF_HOSTED, SHOWN_AUDIENCES, TRIAL_DAYS, type Audience, type Plan, type Region } from "../pricing.ts";
import { Band, Button, DIM, LINK, PageIntro, PANEL, SECOND, SETUP_HREF, ShotGrid, SitePage, SOFT, StartFree, StartFreeCta, TEXT } from "./chrome.tsx";
import { shots } from "./shots.ts";
import { GitHubMark } from "./github-badge.tsx";

const LINE = "#E3E6EA";

const STEPS = [
  { n: "01", title: "Try it", text: `${TRIAL_DAYS} days free, with ${n(CREDITS.trial)} AI credits: enough to build your first apps from how you work.` },
  { n: "02", title: "Set it up", text: `When you subscribe, ${n(CREDITS.onboarding)} AI credits for onboarding, setup and customizing. Building all your apps and shaping them to how you work takes an afternoon.` },
  { n: "03", title: "Run it", text: `Your team works by point and click, with almost no AI. ${n(CREDITS.monthly)} credits arrive every month for the changes you make.` },
];

// The address of the page for this audience; the default (Business) leaves the address bare.
const pageHref = (region: Region, audience: Audience) => {
  const q = new URLSearchParams();
  if (region !== "everywhere") q.set("region", region);
  if (audience !== "business") q.set("for", audience);
  const s = q.toString();
  return s ? `/pricing?${s}` : "/pricing";
};

function AudienceTabs({ audience, region }: { audience: Audience; region: Region }) {
  // One audience shown (Education hidden for now): no tabs.
  if (SHOWN_AUDIENCES.length < 2) return null;
  return (
    <nav aria-label="Plans for" style={`margin:0 auto;display:flex;width:fit-content;gap:4px;border-bottom:1px solid ${LINE}`}>
      {SHOWN_AUDIENCES.map((a) => (
        <a
          href={pageHref(region, a.id)}
          aria-current={audience === a.id ? "page" : undefined}
          style={`margin-bottom:-1px;padding:0 20px 12px;font-size:17px;font-weight:600;border-bottom:2px solid ${audience === a.id ? "#1E90FF" : "transparent"};color:${audience === a.id ? "#0F172B" : DIM}`}
        >
          {a.label}
        </a>
      ))}
    </nav>
  );
}


const Tick = () => (
  <span style="flex-shrink:0;margin-top:2px;color:#1E90FF;display:inline-flex">
    <Icon name="check" size={17} strokeWidth={2} color={LINK} />
  </span>
);

function PlanCard({ plan, region }: { plan: Plan; region: Region }) {
  return (
    <div
      class="card"
      style={`position:relative;display:flex;flex-direction:column;padding:28px;border-radius:14px;background:${PANEL};border:1px solid ${plan.featured ? "#BBDDFF" : LINE}`}
    >
      {plan.featured ? (
        <div aria-hidden="true" style="pointer-events:none;position:absolute;left:0;right:0;top:0;height:112px;border-radius:14px 14px 0 0;background:linear-gradient(180deg,rgba(30,144,255,.16),transparent)"></div>
      ) : null}
      <div style="position:relative">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px">
          <h2 style="margin:0;font-size:20px;font-weight:600;letter-spacing:-.01em;color:#0F172B">{plan.name}</h2>
          {plan.featured ? (
            <span style={`border:1px solid #BBDDFF;border-radius:999px;padding:2px 10px;font-size:12.5px;line-height:18px;font-weight:600;white-space:nowrap;color:${LINK}`}>
              {TRIAL_DAYS} days free
            </span>
          ) : null}
        </div>
        <p style={`margin:4px 0 0;font-size:15px;color:${DIM}`}>{plan.people}</p>
        <p style="margin:24px 0 0;font-size:44px;line-height:1;font-weight:600;letter-spacing:-.03em;white-space:nowrap;color:#0F172B">{plan.price(region)}</p>
        <p style={`margin:8px 0 0;min-height:22px;font-size:14.5px;white-space:nowrap;color:${DIM}`}>
          {plan.per}
          {plan.tax ? ` (${plan.tax(region)})` : ""}
        </p>
        <div style="margin-top:12px;display:flex;flex-direction:column;gap:4px">
          {plan.credits.map((c) => (
            <p style={`margin:0;display:inline-flex;align-items:center;gap:6px;font-size:14.5px;font-weight:500;color:${LINK}`}>
              <Icon name="sparkles" size={15} strokeWidth={1.8} />
              {c}
            </p>
          ))}
        </div>
      </div>
      <ul style={`position:relative;margin:24px 0 0;padding:0;list-style:none;flex:1;display:flex;flex-direction:column;gap:10px;font-size:15px;color:${SOFT}`}>
        {[...plan.includes, ...((region === "india" ? plan.india : plan.everywhere) ?? [])].map((x) => (
          <li style="display:flex;gap:8px">
            <Tick />
            {x}
          </li>
        ))}
        {plan.coming?.map((x) => (
          <li style={`display:flex;gap:8px;color:${DIM}`}>
            <span style={`margin-top:3px;height:fit-content;flex-shrink:0;border-radius:4px;background:#F1F5F9;padding:0 6px;font-size:11.5px;font-weight:600;letter-spacing:.02em;text-transform:uppercase;color:${DIM}`}>
              Coming
            </span>
            {x}
          </li>
        ))}
      </ul>
      {/* Above the button, so every card ends on its button and the buttons share one line. */}
      {plan.more ? (
        <a href={plan.more.href} style="position:relative;margin-top:20px;display:inline-flex;width:fit-content;align-items:center;gap:4px;font-size:15px;font-weight:500">
          {plan.more.label}
          <Icon name="arrow-right" size={15} strokeWidth={2} />
        </a>
      ) : null}
      <div style="position:relative;margin-top:32px">
        {plan.cta ? (
          <Button href={plan.cta.href} outline>
            {plan.cta.href.startsWith("https://github.com/") ? <GitHubMark /> : null}
            {plan.cta.label}
          </Button>
        ) : (
          <div style="display:flex;flex-wrap:wrap;align-items:center;gap:12px 20px">
            <StartFree />
            <a href={SETUP_HREF} style={`font-size:16px;font-weight:500;color:${LINK}`}>
              Book a 30-minute setup
            </a>
          </div>
        )}
      </div>
    </div>
  );
}

// Support for the open Bike (O5b): a wide box under the plans, its price, what it covers, Contact us.
function SupportBox({ plan }: { plan: Plan }) {
  return (
    <div
      aria-label={plan.name}
      role="group"
      style={`margin:20px auto 0;max-width:1120px;display:flex;flex-wrap:wrap;align-items:center;gap:24px 40px;padding:28px;border:1px solid ${LINE};border-radius:14px;background:${PANEL}`}
    >
      <div style="width:280px;flex-shrink:0">
        <h2 style="margin:0;font-size:20px;font-weight:600;letter-spacing:-.01em;color:#0F172B">{plan.name}</h2>
        <p style={`margin:4px 0 0;font-size:15px;color:${DIM}`}>{plan.people}</p>
        <p style="margin:16px 0 0;font-size:32px;line-height:1;font-weight:600;letter-spacing:-.03em;white-space:nowrap;color:#0F172B">{plan.price("everywhere")}</p>
        {plan.per ? <p style={`margin:8px 0 0;font-size:14.5px;color:${DIM}`}>{plan.per}</p> : null}
      </div>
      <ul style={`margin:0;padding:0;list-style:none;flex:1;min-width:260px;display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:10px 32px;font-size:15px;color:${SOFT}`}>
        {plan.includes.map((x) => (
          <li style="display:flex;gap:8px">
            <Tick />
            {x}
          </li>
        ))}
      </ul>
      <div style="flex-shrink:0">
        <Button href="/contact" outline>
          Contact us
        </Button>
      </div>
    </div>
  );
}

function Value({ v }: { v: string | boolean }) {
  if (v === true)
    return (
      <span style="display:inline-flex">
        <Icon name="check" size={17} strokeWidth={2} color={LINK} label="Included" />
      </span>
    );
  if (v === false)
    return (
      <span aria-label="Not included" style="color:#3A4357">
        —
      </span>
    );
  return <span style={`color:${v === "Coming" ? DIM : TEXT}`}>{v}</span>;
}

const Label = ({ children }: { children?: Child }) => <p style={`margin:0;font-size:13.5px;font-weight:600;letter-spacing:.08em;text-transform:uppercase;color:${LINK}`}>{children}</p>;
const H2 = ({ id, children }: { id: string; children?: Child }) => (
  <h2 id={id} style="margin:12px 0 0;max-width:760px;font-size:36px;line-height:1.12;font-weight:600;letter-spacing:-.025em;color:#0F172B">
    {children}
  </h2>
);

function Credits() {
  return (
    <section aria-labelledby="credits" style={`border-top:1px solid ${LINE};border-bottom:1px solid ${LINE}`}>
      <div style="max-width:1120px;margin:0 auto;padding:80px 24px">
        <Label>AI credits</Label>
        <H2 id="credits">AI to get started, then almost none</H2>
        <ol style="position:relative;margin:48px 0 0;padding:0;list-style:none;display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:40px">
          {STEPS.map((s) => (
            <li style="position:relative;display:flex;flex-direction:column;gap:12px">
              <span style={`width:fit-content;font-size:44px;line-height:1;font-weight:600;letter-spacing:-.04em;${SECOND}`}>{s.n}</span>
              <h3 style="margin:0;font-size:21px;font-weight:600;letter-spacing:-.01em;color:#0F172B">{s.title}</h3>
              <p style={`margin:0;font-size:16px;line-height:1.6;color:${SOFT}`}>{s.text}</p>
            </li>
          ))}
        </ol>
        <p style={`margin:40px 0 0;max-width:760px;font-size:16px;line-height:1.6;color:${DIM}`}>
          Unused monthly credits don’t roll over. Need more in a month? Add {n(CREDITS.topUp)} at a time. If a month’s credits run out, Bike stops building new things until the next month, and your team’s work goes on as usual.
        </p>
        <div style="margin-top:48px">
          <ShotGrid items={shots("ccPlan", "table")} />
        </div>
      </div>
    </section>
  );
}

function Compare({ region, audience, plans }: { region: Region; audience: Audience; plans: Plan[] }) {
  const main = plans[0]!;
  // The open Bike, then the hosted plans (O5b), as the cards above.
  const columns = [{ name: "Open source", featured: false }, ...plans.map((p) => ({ name: p.name, featured: !!p.featured }))];
  const rows: { label: string; values: (string | boolean)[] }[] = [
    { label: "Price", values: ["Free", `${main.price(region)} ${main.per}`, "Talk to us"] },
    { label: "Free trial", values: ["Free to run", `${TRIAL_DAYS} days`, "Agreed with you"] },
    { label: audience === "business" ? "People" : "Students", values: ["Any number", "Any number", "Any number"] },
    ...(audience === "education" ? [{ label: "Teachers and staff", values: ["Included", "Included", "Included"] }] : []),
    { label: "AI credits", values: ["Your own Anthropic key, or none", `${n(CREDITS.trial)} in the trial; ${n(CREDITS.onboarding)} to set up, then ${n(CREDITS.monthly)} a month`, "Agreed with you"] },
    { label: "Customize in plain words", values: [true, true, true] },
    { label: "The Audit log", values: [true, true, true] },
    { label: "Your logo on sign-in and emails", values: [true, true, true] },
    { label: "Support", values: ["Paid support, on request", "Email", "Priority"] },
    { label: "Hosted and kept up by us", values: [false, true, true] },
    { label: "On your own servers (on-premise)", values: [true, false, true] },
    { label: "Your own AI model", values: ["Coming", false, "Coming"] },
    { label: "Sign-in with your own accounts", values: ["Coming", false, "Coming"] },
  ];
  const cell = `height:48px;padding:0 16px;border-bottom:1px solid ${LINE}`;
  return (
    <section aria-labelledby="compare" style="max-width:1120px;margin:0 auto;padding:80px 24px">
      <Label>Compare</Label>
      <H2 id="compare">What each plan includes</H2>
      <div style={`margin-top:40px;overflow-x:auto;border:1px solid ${LINE};border-radius:14px;background:${PANEL}`}>
        <table style="width:100%;min-width:760px;border-collapse:collapse;font-size:15px">
          <thead>
            <tr>
              <th style={`${cell};padding-left:20px;text-align:left;font-weight:500;color:${DIM}`}></th>
              {columns.map((p) => (
                <th style={`${cell};text-align:center;font-weight:600;color:${p.featured ? LINK : "#0F172B"}`}>{p.name}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => {
              const last = i === rows.length - 1 ? ";border-bottom:0" : "";
              return (
                <tr>
                  <td style={`${cell};padding-left:20px;color:${SOFT}${last}`}>{r.label}</td>
                  {r.values.map((v) => (
                    <td style={`${cell};text-align:center${last}`}>
                      <Value v={v} />
                    </td>
                  ))}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p style={`margin:16px 0 0;font-size:14.5px;color:${DIM}`}>
        {region === "india" ? "Prices in India include GST." : "Taxes are added where they apply."} While Bike is in its pilot, prices are agreed with each company in writing before anything is charged.
      </p>
    </section>
  );
}

export function PricingPage({ region, audience }: { region: Region; audience: Audience }) {
  const plans = plansFor(audience);
  const [openSource, support] = SELF_HOSTED as [Plan, Plan];
  return (
    <SitePage
      title="Pricing · Bike"
      description="$1 per person a month for businesses. A 30-day free trial, 5,000 AI credits to set up and 2,500 every month."
    >
      <main>
        <PageIntro
          eyebrow="Pricing"
          title={
            <>
              Pay per person <br />
              <span style={SECOND}>The AI to set up is on us</span>
            </>
          }
        >
          Bike uses AI to build your apps from how you work and to change them when you ask. After that, your team works by point and click and needs almost none, so the AI you need is included.
        </PageIntro>

        <Band width={1180} style="padding-top:64px;padding-bottom:80px">
          <section aria-label="Plans">
            <AudienceTabs audience={audience} region={region} />
            {/* The open Bike first, then the hosted plans (O5b); support for the open Bike in its own box. */}
            <div style="margin:40px auto 0;max-width:1120px;display:grid;grid-template-columns:repeat(auto-fit,minmax(300px,1fr));gap:20px">
              {[openSource, ...plans].map((p) => (
                <PlanCard plan={p} region={region} />
              ))}
            </div>
            <SupportBox plan={support} />
          </section>
        </Band>

        <Credits />
        <Compare region={region} audience={audience} plans={plans} />

        <StartFreeCta />
      </main>
    </SitePage>
  );
}

const isShownAudience = (v: string | undefined): v is Audience => SHOWN_AUDIENCES.some((a) => a.id === v);

export const pricingRoutes: RouteDef[] = [
  {
    method: "get",
    path: "/pricing",
    access: "root",
    handle: (c) => {
      // Everywhere's prices only; an old ?region= link still opens the page.
      const a = c.req.query("for");
      return c.html(<PricingPage region="everywhere" audience={isShownAudience(a) ? a : "business"} />);
    },
  },
];
