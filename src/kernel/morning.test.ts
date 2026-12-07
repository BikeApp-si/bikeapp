import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { CapabilityFile } from "../appfile/file.ts";
import { connect } from "../db.ts";
import { schemaFor } from "../tables/apply.ts";
import { installApp, setupCompany } from "./company.ts";
import { queueMorningEmails, type MorningItem } from "./morning.ts";
import { waitingFor } from "./waiting.ts";
import { write } from "./write.ts";

// From Bike 1's tests/morning-snapshot.test.ts: the morning emails read the company's setup once for everyone. For
// every person, that must give exactly their own Waiting on me: the same items, in the same order.

const sql = connect(process.env.FREEWHEEL_TEST_DATABASE_URL!);
afterAll(() => sql.end());
const C = "t-morning";
const S = schemaFor(C);
const ID = { ada: "00000000-0000-4000-8000-000000000ba1", priya: "00000000-0000-4000-8000-000000000ba2", maya: "00000000-0000-4000-8000-000000000ba3", omar: "00000000-0000-4000-8000-000000000ba4", rita: "00000000-0000-4000-8000-000000000ba5" };
const AT = new Date("2026-10-27T13:30:00Z"); // 08:30 in Chicago

const file: CapabilityFile = {
  name: "Time off",
  icon: "calendar-days",
  sheets: [
    {
      id: "requests",
      name: "Requests",
      kind: "list",
      titleColumn: "who",
      row: { one: "request", many: "requests" },
      columns: [{ id: "who", name: "Who", type: "person", default: { kind: "creator" } }, { id: "status", name: "Status", type: "step" }],
      steps: [{ id: "submitted", name: "Submitted", start: true }, { id: "approved", name: "Approved" }, { id: "taken", name: "Taken", end: "final" }],
    },
  ],
  roles: [{ id: "everyone", name: "Everyone", members: { kind: "everyone" }, can: ["see", "add"], scope: "team", scopeColumns: { requests: { column: "who" } } }],
  rules: [
    {
      id: "to_manager",
      text: "Requests go to the person’s manager.",
      reading: { when: "w", then: "t" },
      trigger: { kind: "enters_step", sheet: "requests", step: "submitted" },
      actions: [{ kind: "ask_person", managerOf: "who", step: "submitted", label: "Approve or decline" }],
      enabled: true,
    },
  ],
  later: [],
};

beforeAll(async () => {
  await sql.unsafe(`drop schema if exists ${S} cascade`);
  await setupCompany(
    sql,
    C,
    [
      { id: ID.ada, name: "Ada Admin", email: "ada@morning.example", admin: true },
      { id: ID.priya, name: "Priya Shah", email: "priya@morning.example", manager: ID.ada },
      { id: ID.maya, name: "Maya Chen", email: "maya@morning.example", manager: ID.priya },
      { id: ID.omar, name: "Omar Haddad", email: "omar@morning.example", manager: ID.priya },
      { id: ID.rita, name: "Rita Gomez", email: "rita@morning.example", manager: ID.ada },
    ],
    { timeZone: "America/Chicago" },
  );
  await installApp(sql, C, { key: "time_off", id: "time_off", file }, ID.ada, new Date("2026-10-20T14:00:00Z"));
  for (const who of ["maya", "omar", "priya", "rita", "maya"] as const) await write(sql, { company: C, person: ID[who], way: "screen", today: "2026-10-26", now: new Date("2026-10-26T15:00:00Z") }, [{ kind: "add", app: "time_off", sheet: "requests", values: {} }]);
});

describe("what waits on everyone, read once", () => {
  it("gives each person exactly their own Waiting on me", async () => {
    await queueMorningEmails(sql, C, AT);
    const queued = new Map((await sql.unsafe<{ person: string; payload: { items: MorningItem[] } }[]>(`select person, payload from ${S}.outbox where kind = 'morning'`)).map((o) => [o.person, o.payload.items]));
    expect(queued.size).toBe(2); // Priya (three) and Ada (two)
    for (const person of Object.values(ID)) {
      const own = (await waitingFor(sql, C, person, { at: AT })).map((i) => [i.app, i.sheetId, i.rowId, i.title, i.step, i.label]);
      expect((queued.get(person) ?? []).map((i) => [i.app, i.sheetId, i.rowId, i.title, i.step, i.label]), person).toEqual(own);
    }
  });
});
