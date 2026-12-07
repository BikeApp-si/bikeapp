import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { fernwoodFiles, fernwoodNames, fernwoodPerson } from "../../test/fernwood.ts";
import { connect } from "../db.ts";
import { readCoherence } from "../kernel/coherence.ts";
import { installApps, setupCompany } from "../kernel/company.ts";
import { ontologyInput, ontologyView, readOntology, type OntologyInput } from "../kernel/ontology.ts";
import { schemaFor } from "../tables/apply.ts";
import { q } from "../tables/ddl.ts";
import { useProvider } from "./gateway.ts";
import { queueOntology, runOntology } from "./ontology.ts";
import type { CoherenceOutput } from "./prompts/coherence-check@2.ts";
import type { OntologyOutput } from "./prompts/ontology-writer@2.ts";
import type { ProviderRequest } from "./providers/types.ts";

// Writing the Ontology with prompt 6 and the coherence check before it (Bike 1's server/ontology/write.ts, the AI
// side), with a stand-in model: its answers are scripted here, since Freewheel's Fernwood has no rows and its counts
// differ from the ones Bike 1 recorded. The kernel checks each answer as it would a model's.
const sql = connect(process.env.FREEWHEEL_TEST_DATABASE_URL!);
const C = "t-ai-ontology";
const WADE = fernwoodPerson("Wade Wilson");
const MAYA = fernwoodPerson("Maya Chen");
const who = (person = WADE) => ({ company: C, person, now: new Date("2026-10-27T15:00:00Z") });
let input: OntologyInput;
let coherence: () => CoherenceOutput;
const asked: string[] = [];

const answer = (): OntologyOutput => ({
  intro: "Fernwood is a 14-person software company.",
  paragraphs: ["People holds 14 employees."],
  sentences: input.capabilities.map((c) => ({ capability: c.name, sentence: `${c.name} holds its rows.` })),
  phrases: input.connections.map((c) => ({ connection: c.key, phrase: "work moves on" })),
  worth: ["Two people have no manager."],
});

beforeAll(async () => {
  vi.stubEnv("AI_MODEL_LARGE", "claude-sonnet-5-5");
  vi.stubEnv("AI_MODEL_SMALL", "claude-haiku-5-5");
  vi.spyOn(console, "warn").mockImplementation(() => {});
  await sql.unsafe(`drop schema if exists ${q(schemaFor(C))} cascade`);
  await setupCompany(sql, C, [...fernwoodNames()].map(([id, name]) => ({ id, name, email: `${name.split(" ")[0]!.toLowerCase()}@fernwood.example`, admin: name === "Wade Wilson" })));
  await sql.unsafe(`update ${q(schemaFor(C))}.company set name = 'Fernwood Labs'`);
  await installApps(sql, C, [...fernwoodFiles()].map(([id, file], i) => ({ key: `a${i + 1}`, id, file })), WADE);
  input = await ontologyInput(sql, who());
  useProvider({
    call: async (req: ProviderRequest) => {
      asked.push(req.prompt);
      const text = JSON.stringify(req.prompt === "coherence-check@2" ? coherence() : answer());
      return { model: "claude-sonnet-5-5", text, stop: "done", usage: { tokensIn: 1, tokensOut: 1, cacheRead: 0, cacheWrite: 0 }, ms: 1 };
    },
  });
}, 60_000);
afterAll(async () => {
  useProvider(null);
  vi.unstubAllEnvs();
  await sql.end();
});

describe("writing the Ontology with the AI", () => {
  it("checks how the apps fit together first, then writes the Ontology, and Worth a look leads with what the check found", async () => {
    coherence = () => ({ items: [{ text: "Spend and Tools and budgets both pay for software, with different people approving it.", capabilities: ["Spend", "Tools and budgets"] }] });
    expect(await runOntology(sql, who())).toBe(true);
    expect(asked).toEqual(["coherence-check@2", "ontology-writer@2"]);
    const stored = await readOntology(sql, who());
    expect(stored!.version).toBe(1);
    const found = await readCoherence(sql, who());
    expect(found!.items).toHaveLength(1);
    expect(ontologyView(input, stored, found!.items).worth).toEqual(["Spend and Tools and budgets both pay for software, with different people approving it.", "Two people have no manager."]);
  });

  it("asks neither again while nothing changed", async () => {
    asked.length = 0;
    expect(await runOntology(sql, who())).toBe(false);
    expect(asked).toEqual([]);
  });

  it("keeps the last check when its answer names an app that isn't there, after one retry", async () => {
    await sql.unsafe(`update ${q(schemaFor(C))}.coherence set input_hash = 'old'`);
    coherence = () => ({ items: [{ text: "Payroll pays twice.", capabilities: ["Payroll"] }] });
    asked.length = 0;
    await runOntology(sql, who());
    expect(asked).toEqual(["coherence-check@2", "coherence-check@2"]);
    expect((await readCoherence(sql, who()))!.items[0]!.capabilities).toEqual(["Spend", "Tools and budgets"]);
  });

  it("is queued once at a time, by an admin", async () => {
    expect(await queueOntology(sql, who())).toBe(true);
    expect(await queueOntology(sql, who())).toBe(false);
    expect(await queueOntology(sql, who(MAYA))).toBe(false);
    const jobs = await sql.unsafe(`select kind from ${q(schemaFor(C))}.jobs where kind = 'ontology'`);
    expect(jobs).toHaveLength(1);
  });
});
