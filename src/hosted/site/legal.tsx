// bikeapp.si/privacy and /terms (F17): Bike 1's pages in the site's dark look; Privacy made true of Freewheel (Dec 7),
// with "[… at launch]" where a fact waits for the switch-over.
import type { RouteDef } from "../../web/routes.ts";
import { contact, LegalPage, type LegalSection } from "./legal-page.tsx";

const PRIVACY: LegalSection[] = [
  {
    heading: "What we keep",
    paragraphs: [
      "The people in your company that your admins add to Bike: name, work email, job title, team, manager and start date. The work your company records in Bike, and the files you upload. A log of every change and sign-in, so your admins can see who did what.",
      "To protect sign-in we keep the times of recent attempts with the email and IP address scrambled (hashed), not readable.",
    ],
  },
  {
    heading: "How we use it",
    paragraphs: [
      "Only to run Bike for your company: to show it to the people allowed to see it, run your rules, and send sign-in codes and the emails your rules ask for. We don’t sell it, we don’t show ads, and we use no tracking or third-party analytics. Bike counts visits to bikeapp.si’s pages itself, without cookies, and keeps only each day’s totals. Bike’s cookies are the ones sign-in needs, to keep you signed in, and one more on bikeapp.si: when a link brings you there, it remembers for 30 days the one word the link names (such as where it was shared) or the name of the site you came from, and nothing else. If you then create a company, that word or site is kept with it, so we know how people find Bike.",
    ],
  },
  {
    heading: "AI",
    paragraphs: [
      "When Bike uses AI, it sends our AI provider (Anthropic) only what that task needs: how your areas of work are set up, what you typed, documents you uploaded for Bike to read, up to 20 sample rows of a file you import, a report’s result table, or the one row and file a suggestion is about. Under its commercial terms, Anthropic doesn’t use this to train its models.",
      "Everyday work (forms, tables, approvals and the rules that pass work between areas) runs without AI.",
    ],
  },
  {
    heading: "Where it lives",
    paragraphs: [
      "Your data and the files you upload are stored with our hosting provider, Amazon Web Services, in Mumbai, India, and emails are sent through Postmark. Each company’s data is kept separate and checked on every read and write.",
    ],
  },
  {
    heading: "How long, and your choices",
    paragraphs: [
      "We keep your company’s data while it uses Bike. When your company leaves, or asks us to, we delete it within 30 days.",
      <>You can ask to see, correct or delete what Bike holds about you. If you use Bike at work, start with your company’s Bike admin; you can also write to us at {contact}.</>,
    ],
  },
  {
    heading: "Changes",
    paragraphs: ["We’ll update this page as Bike grows and email your admins about changes that matter."],
  },
];

const TERMS: LegalSection[] = [
  {
    heading: "Bike is in a pilot",
    paragraphs: [
      "Bike is early software, used by a small number of companies while we build it. Features may change, be added or be removed, and things may not always work as they should. We’ll tell your admins about changes that matter to you.",
      "Any fees will be agreed with you in writing before they apply.",
    ],
  },
  {
    heading: "Your data stays yours",
    paragraphs: [
      "Everything your company puts into Bike belongs to your company. You let us store and process it only to run Bike for you, as our Privacy page describes. We don’t sell it and don’t use it for anything else.",
      "Your admins can export each area of work as CSV at any time.",
    ],
  },
  {
    heading: "Using Bike",
    paragraphs: [
      "Your admins decide who in your company can sign in and what each person can see and do. Keep sign-in codes to yourself, and use Bike only for your company’s lawful work.",
      "AI in Bike proposes plans, rules and suggestions; nothing it proposes is live until a person confirms it. Reports are worked out from your own data, but check anything important before you rely on it.",
    ],
  },
  {
    heading: "No guarantees during the pilot",
    paragraphs: [
      "Bike is provided as it is, without warranties. As far as the law allows, we aren’t liable for indirect losses, lost profits or lost data arising from your use of Bike during the pilot.",
    ],
  },
  {
    heading: "Ending",
    paragraphs: [
      "You can stop using Bike at any time. If we end the pilot, we’ll give your admins at least 30 days’ notice so you can export your data. After your company leaves, we delete its data as our Privacy page says.",
      "A company created from a trial link may be deleted after 30 days without activity.",
    ],
  },
  {
    heading: "Changes and contact",
    paragraphs: [<>We may update these terms as Bike grows, and we’ll email your admins before a change takes effect. Questions: {contact}.</>],
  },
];

export const legalRoutes: RouteDef[] = [
  {
    method: "get",
    path: "/privacy",
    access: "root",
    handle: (c) =>
      c.html(<LegalPage title="Privacy" updated="December 10, 2026" intro="Bike is in a pilot with a few companies. This page says, in plain words, what we keep about your company and its people, why, and where." sections={PRIVACY} />),
  },
  {
    method: "get",
    path: "/terms",
    access: "root",
    handle: (c) =>
      c.html(<LegalPage title="Terms" updated="October 30, 2026" intro="These terms cover your company’s use of Bike during its pilot. They are short on purpose; we’ll replace them with fuller terms before Bike leaves the pilot." sections={TERMS} />),
  },
];
