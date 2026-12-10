import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { connect } from "../db.ts";
import { createCompany } from "../kernel/directory.ts";
import { resetAuth } from "../auth/test-helpers.ts";
import { schemaFor } from "../tables/apply.ts";
import { newCompanies, newCompanyLine } from "./new-companies.ts";

// The start-of-day check's new companies: the last 14 days only, practice copies left out, each with its source, the
// founder's email domain, an app built, people added, whether anyone came back on a later day, and its last active
// day, in India's days. It only reads.
const sql = connect(process.env.FREEWHEEL_TEST_DATABASE_URL!);
afterAll(() => sql.end());
beforeAll(() => resetAuth(sql, "tnewco"));
const S = (a: string) => `"${schemaFor(a)}"`;
const NOW = new Date("2033-05-20T03:00:00Z");
const at = (iso: string) => new Date(iso);

describe("the new companies of the last 14 days", () => {
  it("say where each came from and how far it got", async () => {
    // Made at 20:00 UTC on May 10: May 11 in India.
    const busy = await createCompany(sql, { address: "tnewcobusy", name: "Busy Labs", timeZone: "UTC", admin: { name: "Bo Founder", email: "bo@busylabs.example" }, source: "linkedin", at: at("2033-05-10T20:00:00Z") });
    await createCompany(sql, { address: "tnewcoquiet", name: "Quiet Co", timeZone: "UTC", admin: { name: "Qi", email: "qi@quiet.example" }, at: at("2033-05-15T06:00:00Z") });
    await createCompany(sql, { address: "tnewcoold", name: "Old Co", timeZone: "UTC", admin: { name: "Ol", email: "ol@old.example" }, at: at("2033-05-01T06:00:00Z") });
    await createCompany(sql, { address: "tnewcocopy", name: "Copy Co", timeZone: "UTC", admin: { name: "Co", email: "co@copy.example" }, at: at("2033-05-16T06:00:00Z") });
    await sql.unsafe(`update bike.companies set practice_of = 'tnewcobusy' where address = 'tnewcocopy'`);

    // Busy: the founder signs in that day, adds two people and an app, and comes back on May 13 (India) with a change.
    const b = S(busy.address);
    await sql.unsafe(`insert into ${b}.sessions (id, person, expires_at, created_at) values ($1, $2, $3, $4)`, [randomUUID(), busy.personId, "2033-06-10T00:00:00Z", "2033-05-10T20:05:00Z"]);
    await sql.unsafe(`insert into ${b}.people (id, name, email) values ($1, 'Ana', 'ana@busylabs.example'), ($2, 'Ben', 'ben@busylabs.example')`, [randomUUID(), randomUUID()]);
    await sql.unsafe(`insert into ${b}.apps (id, key, version) values ('crm', 'crm', 1)`);
    await sql.unsafe(`insert into ${b}.change_sets (id, at, who, way) values ($1, $2, $3, 'screen')`, [randomUUID(), "2033-05-12T19:00:00Z", busy.personId]);
    // A change no person made (a rule on a date) isn't someone coming back.
    await sql.unsafe(`insert into ${b}.change_sets (id, at, who, way) values ($1, $2, null, 'rule')`, [randomUUID(), "2033-05-18T03:00:00Z"]);

    const list = (await newCompanies(sql, NOW)).filter((c) => c.address.startsWith("tnewco"));
    expect(list).toEqual([
      { address: "tnewcobusy", name: "Busy Labs", createdOn: "2033-05-11", source: "linkedin", founderDomain: "busylabs.example", builtApp: true, peopleAdded: 2, cameBack: true, lastActiveOn: "2033-05-13" },
      { address: "tnewcoquiet", name: "Quiet Co", createdOn: "2033-05-15", source: null, founderDomain: "quiet.example", builtApp: false, peopleAdded: 0, cameBack: false, lastActiveOn: null },
    ]);
    expect(newCompanyLine(list[0]!)).toBe("2033-05-11  Busy Labs (tnewcobusy) · from linkedin · @busylabs.example · built an app · 2 people added · came back · last active 2033-05-13");
    expect(newCompanyLine(list[1]!)).toBe("2033-05-15  Quiet Co (tnewcoquiet) · from — · @quiet.example · no app yet · 0 people added · not back yet · last active —");
    // No names or full emails anywhere.
    expect(JSON.stringify(list)).not.toMatch(/Bo Founder|bo@|ana@/);
  });
});
