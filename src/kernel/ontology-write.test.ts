import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { fernwoodFiles, fernwoodNames, fernwoodPerson } from "../../test/fernwood.ts";
import { connect } from "../db.ts";
import { schemaFor } from "../tables/apply.ts";
import { q } from "../tables/ddl.ts";
import { installApps, setupCompany } from "./company.ts";
import { ontologyInput, readOntology, type OntologyInput, type OntologyWritten } from "./ontology.ts";
import { due, ONTOLOGY_EVERY_MS, writeOntology, writtenOf, type WriteWith } from "./ontology-write.ts";

// Writing the Ontology with prompt 6 (Bike 1's server/ontology/write.test.ts; a scripted stand-in here): once when it
// is out of date, at most every 10 minutes, and never with an answer the kernel refuses.
const sql = connect(process.env.FREEWHEEL_TEST_DATABASE_URL!);
afterAll(() => sql.end());

const COMPANY = "t-ontology-write";
const WADE = fernwoodPerson("Wade Wilson");
const NOW = new Date("2026-10-27T15:00:00Z");
const who = (now = NOW) => ({ company: COMPANY, person: WADE, now });
let input: OntologyInput;
let answer: () => OntologyWritten;
let calls = 0;
const prompt6: WriteWith = async () => {
  calls++;
  return answer();
};

beforeAll(async () => {
  await sql.unsafe(`drop schema if exists ${q(schemaFor(COMPANY))} cascade`);
  await setupCompany(
    sql,
    COMPANY,
    [...fernwoodNames()].map(([id, name]) => ({ id, name, email: `${name.split(" ")[0]!.toLowerCase()}@fernwood.example`, admin: name === "Wade Wilson" })),
  );
  await installApps(sql, COMPANY, [...fernwoodFiles()].map(([id, file], i) => ({ key: `a${i + 1}`, id, file })), WADE);
  input = await ontologyInput(sql, who());
  answer = () =>
    writtenOf({
      intro: "Fernwood is a 14-person software company.",
      paragraphs: ["People holds 14 employees."],
      sentences: input.capabilities.map((c) => ({ capability: c.name, sentence: `${c.name} holds its rows.` })),
      phrases: input.connections.map((c) => ({ connection: c.key, phrase: "work moves on" })),
      worth: [],
    });
}, 60_000);

describe("writing the Ontology", () => {
  it("is due when there is none, or when its inputs changed at least 10 minutes after the last", () => {
    const at = new Date("2026-10-27T15:00:00Z");
    expect(due(null, "h")).toBe(true);
    expect(due({ inputHash: "h", writtenAt: at }, "h", new Date(at.getTime() + ONTOLOGY_EVERY_MS))).toBe(false);
    expect(due({ inputHash: "h", writtenAt: at }, "new", new Date(at.getTime() + ONTOLOGY_EVERY_MS - 1))).toBe(false);
    expect(due({ inputHash: "h", writtenAt: at }, "new", new Date(at.getTime() + ONTOLOGY_EVERY_MS))).toBe(true);
  });

  it("writes once, then not again while nothing changed", async () => {
    expect(await writeOntology(sql, who(), prompt6)).toBe(true);
    expect((await readOntology(sql, who()))!.version).toBe(1);
    const before = calls;
    expect(await writeOntology(sql, who(new Date(NOW.getTime() + 2 * ONTOLOGY_EVERY_MS)), prompt6)).toBe(false);
    expect(calls).toBe(before);
  });

  it("keeps the last version when the answer doesn't pass the kernel's check", async () => {
    const good = answer;
    answer = () => ({ ...good(), paragraphs: ["Purchases over $7,777 go to Krishna."] });
    // Out of date: its inputs changed (a company name now) long after the last version.
    await sql.unsafe(`update ${q(schemaFor(COMPANY))}.company set name = 'Fernwood Labs'`);
    const before = calls;
    expect(await writeOntology(sql, who(new Date(NOW.getTime() + 2 * ONTOLOGY_EVERY_MS)), prompt6)).toBe(false);
    expect(calls).toBe(before + 1);
    const kept = await readOntology(sql, who());
    expect(kept!.version).toBe(1);
    expect(kept!.written.paragraphs).toEqual(["People holds 14 employees."]);
    answer = good;
  });
});
