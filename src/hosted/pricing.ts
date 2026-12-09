// Bike's plans and AI credits (Nov 5): the pricing page and llms.txt read them from here, so a number changes in
// one place. Per person, per month, priced for India and for everywhere else. No free plan: a 30-day trial. No
// checkout yet: every plan leads to Start free (sign-up, the trial), and the Terms' "any fees will be agreed with you in writing" holds.
//
// The idea the page carries: Bike needs AI to set a company up and to change it; after that, people work by point
// and click with almost none. So the AI to start is included (onboarding credits), and a monthly refill covers changes.
//
// AI is sold as credits, not as Claude's dollars (Nov 5): a call costs its Claude price × MARKUP, and a credit
// is CREDIT_USD of that. The product counts them in src/hosted/ai/credits.ts.

export const MARKUP = 1.5;
export const CREDIT_USD = 0.01;

// The credits a call takes: its Claude cost marked up, in credits, rounded up.
export const creditsFor = (claudeUsd: number) => Math.ceil((claudeUsd * MARKUP) / CREDIT_USD - 1e-9);

export const n = (x: number) => x.toLocaleString("en-US");

export type Region = "india" | "everywhere";
export const REGIONS: { id: Region; label: string }[] = [
  { id: "india", label: "India" },
  { id: "everywhere", label: "Everywhere" },
];

// Who the price is for (Nov 5, the tabs above the plans, as Adobe's): companies by person, schools and
// colleges by student.
export type Audience = "business" | "education";
export const AUDIENCES: { id: Audience; label: string }[] = [
  { id: "business", label: "Business" },
  { id: "education", label: "Educational institutions" },
];
// Educational institutions' tab is hidden for now (Nov 13); true shows it again, on Pricing and in llms.txt.
export const EDUCATION_SHOWN = false;
export const SHOWN_AUDIENCES = AUDIENCES.filter((a) => a.id !== "education" || EDUCATION_SHOWN);

// The price a seat, by who it's for and where they are.
export const SEAT: Record<Audience, { unit: string; price: Record<Region, string> }> = {
  business: { unit: "person", price: { india: "₹50", everywhere: "$1" } },
  education: { unit: "student", price: { india: "₹10", everywhere: "$0.20" } },
};
// In brackets after the price's "per person a month"; where taxes are added, the table's note says so.
export const TAX: Record<Region, string> = { india: "taxes included", everywhere: "plus taxes" };

export const TRIAL_DAYS = 30;
export const CREDITS = {
  trial: 1000, // in the 30-day free trial, before the company subscribes
  onboarding: 5000, // once, when a company or school subscribes: onboarding, setup and customization
  monthly: 2500, // every month after, refilled free; unused credits don't roll over
  topUp: 1000, // more when needed
};

export type Plan = {
  name: string;
  price: (r: Region) => string; // "₹50", "Free", "Talk to us"
  per: string | null; // "per person a month"
  tax?: (r: Region) => string;
  people: string;
  credits: string[]; // the AI it comes with, in words, one line each
  includes: string[];
  coming?: string[]; // promised only as coming, never as live
  india?: string[]; // included, and shown on the India tab only (0.7's Accounts, Dec 5)
  everywhere?: string[]; // included, and shown on the Everywhere tab only (Freewheel's USA and Everywhere packs)
  featured?: boolean;
  // Where its button leads; none: Start free (/signup).
  cta?: { label: string; href: string };
  // A link under the button.
  more?: { label: string; href: string };
};

const INCLUDES = ["Any apps, built from how you work", "Change them in plain words with Customize", "Point and click for everyone", "Every change in the Audit log", "Your logo on sign-in and emails", "Email support"];

// The plans for each tab: the plan by seat, with its 30-day free trial, and Enterprise (on-premise is one of its options).
export function plansFor(a: Audience): Plan[] {
  const seat = SEAT[a];
  const main = a === "business" ? "Business" : "Education";
  return [
    {
      name: main,
      price: (r) => seat.price[r],
      per: `per ${seat.unit} a month`,
      tax: (r) => TAX[r],
      people: a === "business" ? "Any number of people" : "Any number of students",
      // One plan with a free trial (Nov 5): 30 days with 1,000 credits, then 5,000 to set up, then 2,500 a month.
      credits: [`${n(CREDITS.trial)} AI credits in the ${TRIAL_DAYS}-day free trial`, `${n(CREDITS.onboarding)} to set up when you subscribe`, `${n(CREDITS.monthly)} free every month after`],
      // Education charges by student; teachers and staff come with it (Nov 5).
      includes: a === "education" ? ["Teachers and staff included, at no extra cost", ...INCLUDES] : INCLUDES,
      india: ["Accounts for Indian companies: GST and TDS (beta)"],
      everywhere: ["Accounts for the USA (sales tax) and everywhere else (a tax you set) (beta)"],
      featured: true,
    },
    {
      name: "Enterprise",
      price: () => "Talk to us",
      per: null,
      people: a === "business" ? "Larger companies, your own terms" : "School groups and universities",
      credits: ["AI credits agreed with you"],
      // On-premise is the open Bike with our support (O5b, Nov 13), out since Bike 2.0.0 (F20, Dec 8). Admins' own AI
      // (MCP) is in every plan now, so it's no longer coming.
      includes: [`Everything in ${main}`, "Priority support", "On your own servers (on-premise), if you choose"],
      coming: ["Your own AI model, if you choose", "Sign-in with your own accounts", "The Audit log kept longer, and exported"],
    },
  ];
}

export const PLANS = plansFor("business");

// The open Bike (O5b, Nov 13): Bike on a company's own server, free under Apache-2.0, and paid support for it,
// priced with each company ("Talk to us"). The same for businesses and schools. Out since Bike 2.0.0 (F20, Dec 8):
// its card leads to the code on GitHub, and the install guide is on /open-source and in the docs.

export const SELF_HOSTED: Plan[] = [
  {
    name: "Open source",
    price: () => "Free",
    per: "on your own server",
    people: "Apache-2.0, Bike 2.0.0",
    credits: ["Your own Anthropic key, or no AI at all"],
    includes: ["All of Bike: apps, Customize, rules, reports", "Your data is kept on your own server", "Installed with Docker Compose, with a daily backup"],
    cta: { label: "Get it on GitHub", href: "https://github.com/BikeApp-si/bikeapp" },
  },
  {
    name: "Support",
    price: () => "Talk to us",
    per: null,
    people: "For companies running Bike themselves",
    credits: [],
    includes: ["Help installing: a call with your IT, or a session you open", "Help with every update", "Email answers within one working day", "No standing access to your server: you send logs when you ask for help"],
  },
];

// What building one app costs at Claude's prices, from the cost report (checked Nov 5), and so in credits.
export const APP_CLAUDE_USD = [0.1, 0.2] as const;
export const APP_CREDITS = `${creditsFor(APP_CLAUDE_USD[0])}–${creditsFor(APP_CLAUDE_USD[1])}`;
