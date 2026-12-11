import type { CapabilityFile } from "../src/appfile/file.ts";

// Bike 1's tests/customize-n1.ts and tests/customize-n3.ts.

// N1's Customize requests (plan §9f): the four an admin's AI asked for on Dec 6, on an app made that day with no rows,
// then two on the same app with rows. Recorded by scripts/ai-record.ts in this order, each app's in its own chat;
// replayed by server/chat/customize-n1.test.ts. Each must end in a preview that applies, never "would change rows
// you already have" when there are none.

export const N1 = {
  empty: [
    "Add Champion and Economic buyer to the roles in People, and Scale to the plans in Deals",
    "Make Data stack in Companies plain text instead of a choice",
    "Not every activity has a deal, so make Deal optional in Activities",
    "Keep CRM id unique in People, so we can match rows when we import",
  ],
  withRows: ["Add Scale to the plans in Deals", "Make Plan in Deals plain text instead of a choice"],
} as const;

const choices = (...names: string[]) => names.map((n) => ({ id: n.toLowerCase().replace(/\W+/g, "_"), name: n }));

// The app as the admin's AI had it made (§9f), cut to the questions the requests touch.
export function salesPipelineFile(name: string, admins: string[]): CapabilityFile {
  return {
    name,
    icon: "briefcase",
    sheets: [
      {
        id: "companies",
        name: "Companies",
        kind: "list",
        row: { one: "company", many: "companies" },
        titleColumn: "name",
        columns: [
          { id: "name", name: "Company", type: "text", required: true },
          { id: "website", name: "Website", type: "text" },
          { id: "data_stack", name: "Data stack", type: "choice", options: choices("Snowflake", "BigQuery", "Postgres") },
        ],
      },
      {
        id: "people",
        name: "People",
        kind: "list",
        row: { one: "person", many: "people" },
        titleColumn: "name",
        columns: [
          { id: "name", name: "Name", type: "text", required: true },
          { id: "crm_id", name: "CRM id", type: "text" },
          { id: "email", name: "Email", type: "email" },
          { id: "role", name: "Role", type: "choice", options: choices("Founder", "Engineer", "Analyst") },
          { id: "company", name: "Company", type: "link", link: { sheet: "companies" } },
        ],
      },
      {
        id: "deals",
        name: "Deals",
        kind: "list",
        row: { one: "deal", many: "deals" },
        titleColumn: "name",
        columns: [
          { id: "name", name: "Deal", type: "text", required: true },
          { id: "company", name: "Company", type: "link", link: { sheet: "companies" } },
          { id: "plan", name: "Plan", type: "choice", options: choices("Starter", "Growth") },
          { id: "value", name: "Value", type: "money" },
          { id: "status", name: "Status", type: "step" },
        ],
        steps: [
          { id: "new", name: "New", start: true },
          { id: "trial", name: "Trial" },
          { id: "won", name: "Won", end: "final", button: "Mark won" },
          { id: "lost", name: "Lost", end: "exit", button: "Mark lost" },
        ],
      },
      {
        id: "activities",
        name: "Activities",
        kind: "list",
        row: { one: "activity", many: "activities" },
        titleColumn: "subject",
        columns: [
          { id: "subject", name: "Subject", type: "text", required: true },
          { id: "type", name: "Type", type: "choice", options: choices("Call", "Email", "Meeting") },
          { id: "deal", name: "Deal", type: "link", link: { sheet: "deals" }, required: true },
          { id: "on", name: "Date", type: "date" },
        ],
      },
    ],
    roles: [{ id: "sales", name: "Sales", members: { kind: "people", people: admins }, can: ["see", "add", "edit", "delete", "move_steps", "customize"], scope: "all" }],
    rules: [],
    later: [],
  };
}

// The rows the second app has: three deals, two with a plan.
export const N1_DEALS = [
  { name: "Northwind", plan: "starter" },
  { name: "Kova", plan: "growth" },
  { name: "Orbit" },
] as const;

// N3's Customize requests (plan §9f): a digest each morning instead of an email per deal, a rule paused, and what
// Bike already does with a row that waits on someone. Recorded by scripts/ai-record.ts in this order, each in its own
// chat; replayed by server/chat/customize-n3.test.ts.

export const N3 = {
  digest: "Every morning at 7, email Wade one list of the open deals whose next action is today or earlier",
  pause: "Pause the rule that emails Wade on every new deal",
  waits: "Stop asking for the next action once a deal is won",
  // Dec 11: a rule that changes the row that ran it (the GTM agent's Stage date, which no rule could keep).
  stageDate: "Add a Status date to deals, and whenever a deal's status changes, set its Status date to today",
} as const;

// The sales pipeline with a Next action date on each deal, a rule that emails Wade on every new deal, and one that
// asks Wade to set a new deal's next action.
export function dealDeskFile(admin: string): CapabilityFile {
  const file = salesPipelineFile("Deal desk", [admin]);
  const deals = file.sheets.find((s) => s.id === "deals")!;
  deals.columns.push({ id: "next", name: "Next action", type: "date" });
  file.rules.push(
    {
      id: "hello",
      text: "Email Wade on every new deal",
      reading: { when: "A deal is added", then: "Wade gets an email" },
      trigger: { kind: "row_created", sheet: "deals" },
      actions: [{ kind: "notify", people: [admin], message: "A new deal was added" }],
      enabled: true,
    },
    {
      id: "next",
      text: "When a deal is added, ask Wade to set its next action",
      reading: { when: "A deal is added", then: "It waits on Wade until its Next action is set" },
      trigger: { kind: "row_created", sheet: "deals" },
      actions: [{ kind: "ask_person", person: admin, until: "next", label: "Set the next action" }],
      enabled: true,
    },
  );
  return file;
}
