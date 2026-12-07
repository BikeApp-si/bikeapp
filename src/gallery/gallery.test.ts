import { randomUUID } from "node:crypto";
import { existsSync, readdirSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { CapabilityFile } from "../appfile/file.ts";
import { connect } from "../db.ts";
import { setupCompany } from "../kernel/company.ts";
import { companyRules } from "../kernel/company-rules.ts";
import { eventsOf } from "../kernel/events.ts";
import { write } from "../kernel/write.ts";
import { schemaFor } from "../tables/apply.ts";
import { q } from "../tables/ddl.ts";
import { addSet, previewSet, suggestSlots, type Added } from "./add.ts";
import { checkSet } from "./check.ts";
import { loadSet, type AppSet } from "./format.ts";

// Bike 1's server/kernel/gallery/gallery.test.ts: the app sets in gallery/ and the test sample, checked and added.
const ROOT = path.join(import.meta.dirname, "..", "..");
const SAMPLE = path.join(ROOT, "test/gallery/sample");
const sample = () => loadSet(SAMPLE);
const ALL = ["categories", "requests", "allowances"];

const sql = connect(process.env.FREEWHEEL_TEST_DATABASE_URL!);
afterAll(async () => {
  vi.unstubAllEnvs();
  await sql.end();
});

// A fresh company for each part, as Bike 1's kernelWorkspace: Ada (admin) manages Priya and Rita; Priya manages Maya
// and Omar.
type K = { company: string; id: Record<"ada" | "priya" | "rita" | "maya" | "omar", string> };
let made = 0;
async function company(): Promise<K> {
  const co = `t-gallery-${++made}`;
  await sql.unsafe(`drop schema if exists ${q(schemaFor(co))} cascade`);
  const id = { ada: randomUUID(), priya: randomUUID(), rita: randomUUID(), maya: randomUUID(), omar: randomUUID() };
  await setupCompany(sql, co, [
    { id: id.ada, name: "Ada Admin", email: "ada@k.example", admin: true },
    { id: id.priya, name: "Priya Nair", email: "priya@k.example", manager: id.ada },
    { id: id.rita, name: "Rita Gomez", email: "rita@k.example", manager: id.ada },
    { id: id.maya, name: "Maya Chen", email: "maya@k.example", manager: id.priya },
    { id: id.omar, name: "Omar Ali", email: "omar@k.example", manager: id.priya },
  ]);
  return { company: co, id };
}
const who = (k: K, n: keyof K["id"] = "ada") => ({ company: k.company, person: k.id[n] });
const choice = (k: K, apps = ALL) => ({ apps, slots: { approver: [k.id.priya], team_leads: [k.id.rita, k.id.priya] } });
const problems = (r: ReturnType<typeof checkSet>) => (r.ok ? [] : r.problems);
const appCount = async (k: K) => (await sql.unsafe<{ n: number }[]>(`select count(*)::int as n from ${q(schemaFor(k.company))}.apps`))[0]!.n;
const fileOf = async (k: K, id: string) =>
  (await sql.unsafe<{ file: CapabilityFile }[]>(`select v.file from ${q(schemaFor(k.company))}.apps a join ${q(schemaFor(k.company))}.app_versions v on v.app = a.id and v.version = a.version where a.id = $1`, [id]))[0]!.file;

describe("the set's check", () => {
  it("passes every set in gallery/ and the sample", () => {
    const dir = path.join(ROOT, "gallery");
    const sets = existsSync(dir) ? readdirSync(dir).map((d) => path.join(dir, d)) : [];
    expect(sets.length).toBeGreaterThan(0);
    for (const d of [...sets, SAMPLE]) expect(problems(checkSet(loadSet(d))), d).toEqual([]);
  });

  it("names an app or a slot the set doesn't have", () => {
    const set = sample();
    (set.files.requests as CapabilityFile).sheets[0]!.columns[2]!.link!.capability = "@app:suppliers";
    (set.files.categories as CapabilityFile).roles[0]!.members = { kind: "people", people: ["@slot:principal"] };
    expect(problems(checkSet(set))).toEqual([
      "Categories: names a role slot “principal” that the set doesn't have.",
      "Requests: names an app “suppliers” that isn't in the set.",
    ]);
  });

  it("runs the kernel's file check on each app: over the limits is refused", () => {
    const set = sample();
    const cols = (set.files.categories as CapabilityFile).sheets[0]!.columns;
    for (let i = 0; i < 40; i++) cols.push({ id: `extra_${i}`, name: `Extra ${i}`, type: "text" });
    expect(problems(checkSet(set))[0]).toMatch(/^Categories: .*40/);
  });

  it("refuses a rule that sets itself off again through another app", () => {
    const set = sample();
    const part = (id: string, app: string, sheet: string, to: string, toSheet: string, map: Record<string, unknown>) => ({
      id,
      capabilityId: `@app:${app}`,
      trigger: { kind: "row_created", sheet },
      actions: [{ kind: "create_row_in", target: { capability: `@app:${to}`, sheet: toSheet }, map }],
    });
    set.companyRules = [
      {
        id: "again",
        text: "Each request adds a category, and each category a request.",
        reading: { when: "A request or category is added", then: "One of the other is added" },
        enabled: true,
        applications: [
          part("requests", "requests", "requests", "categories", "categories", { name: "From a request" }),
          part("categories", "categories", "categories", "requests", "requests", { what: "From a category", amount: 1 }),
        ],
      },
    ];
    expect(problems(checkSet(set))).toHaveLength(1);
    expect(problems(checkSet(set))[0]).toMatch(/Categories|Requests/);
  });

  it("refuses two apps with the same name", () => {
    const set = sample();
    (set.files.allowances as CapabilityFile).name = "requests";
    expect(problems(checkSet(set))).toContain("Two apps are called “requests”.");
  });
});

describe("adding a set", () => {
  let k: K;
  let added: Added;
  beforeAll(async () => {
    vi.stubEnv("AI_PROVIDER", "fixtures"); // a model is there, so the Ontology's writer is queued
    k = await company();
    added = await addSet(sql, who(k), sample(), choice(k));
  });
  const id = (key: string) => added.apps.find((a) => a.key === key)!.id;
  const S = () => q(schemaFor(k.company));

  it("adds every app in one change set, from the gallery, with the set's name and version", async () => {
    expect(added.apps.map((a) => a.name)).toEqual(["Categories", "Requests", "Allowances"]);
    const [cs] = await sql.unsafe<{ way: string; who: string }[]>(`select way, who from ${S()}.change_sets where id = $1`, [added.changeSet]);
    expect(cs).toEqual({ way: "gallery", who: k.id.ada });
    const items = await sql.unsafe<{ app: string; from_version: number; to_version: number }[]>(`select app, from_version, to_version from ${S()}.app_changes where change_set = $1`, [added.changeSet]);
    expect(items.map((i) => i.app).sort()).toEqual(ALL.map(id).sort());
    expect(items.every((i) => i.from_version === 0 && i.to_version === 1)).toBe(true);
    const created = await eventsOf(sql, k.company, { event: ["capability.created"] });
    expect(created.filter((e) => e.details.changeSet === added.changeSet).map((e) => e.app).sort()).toEqual(ALL.map(id).sort());
    const [set] = await eventsOf(sql, k.company, { event: ["set.added"] });
    expect(set!.details).toEqual({
      set: "Sample office",
      version: 1,
      apps: ["Categories", "Requests", "Allowances"],
      roles: ["Approver: Priya Nair", "Team leads: Rita Gomez and Priya Nair"],
      companyRules: 1,
      changeSet: added.changeSet,
    });
  });

  it("fills the slots with the people picked and the links with the new apps", async () => {
    const requests = await fileOf(k, id("requests"));
    expect(requests.roles.find((r) => r.id === "approver")!.members).toEqual({ kind: "people", people: [k.id.priya] });
    expect(requests.rules[0]!.actions[0]).toMatchObject({ kind: "ask_person", person: k.id.priya });
    expect(requests.sheets[0]!.columns.find((c) => c.id === "category")!.link).toEqual({ capability: id("categories"), sheet: "categories", pick: true });
    const categories = await fileOf(k, id("categories"));
    expect(categories.roles[0]!.members).toEqual({ kind: "people", people: [k.id.rita, k.id.priya] });
  });

  it("adds the set's company rules to the company's, applied to its apps", async () => {
    const { rules } = await companyRules(sql, k.company, k.id.ada);
    expect(rules.map((r) => r.id)).toEqual(["big_requests"]);
    expect(rules[0]!.applications[0]).toMatchObject({ capabilityId: id("requests"), actions: [{ kind: "notify", people: [k.id.rita, k.id.priya] }] });
  });

  it("works at once: a request waits on the approver", async () => {
    const ctx = { company: k.company, person: k.id.maya, way: "screen" as const, today: new Date().toISOString().slice(0, 10) };
    const out = await write(sql, ctx, [{ kind: "add", app: id("requests"), sheet: "requests", values: { what: "Monitor", amount: 25000 } }]);
    const added = out.changes.find((c) => c.row === out.rows[0]);
    expect(added?.after?.status).toBe("submitted");
  });

  it("queues the Ontology's writer, as after a build", async () => {
    const [n] = await sql.unsafe<{ n: number }[]>(`select count(*)::int as n from ${S()}.jobs where kind = 'ontology' and status = 'queued'`);
    expect(n!.n).toBe(1);
  });

  it("is refused a second time, naming the apps it already has, and writes nothing", async () => {
    const before = await appCount(k);
    await expect(addSet(sql, who(k), sample(), choice(k))).rejects.toThrow("You already have an app called Categories.");
    const preview = await previewSet(sql, who(k), sample(), choice(k));
    expect(preview.problems).toEqual([
      "You already have an app called Categories.",
      "You already have an app called Requests.",
      "You already have an app called Allowances.",
    ]);
    expect(await appCount(k)).toBe(before);
  });
});

describe("what's refused before anything is added", () => {
  let k: K;
  beforeAll(async () => {
    k = await company();
  });
  const refused = async (set: AppSet, c: ReturnType<typeof choice>, as: "ada" | "maya" = "ada") => {
    const before = await appCount(k);
    const err = await addSet(sql, who(k, as), set, c).then(() => null, (e: Error) => e.message);
    expect(await appCount(k)).toBe(before);
    return err;
  };

  it("an employee adding a set", async () => {
    expect(await refused(sample(), choice(k), "maya")).toBe("Only admins can do that.");
  });

  it("a slot nobody fills, and a one-person slot filled with two", async () => {
    expect(await refused(sample(), { ...choice(k), slots: { approver: [], team_leads: [k.id.rita] } })).toBe("Pick who is Approver.");
    expect(await refused(sample(), { ...choice(k), slots: { approver: [k.id.priya, k.id.rita], team_leads: [k.id.rita] } })).toBe("Approver is one person: pick one.");
  });

  it("an app picked without one it links to", async () => {
    expect(await refused(sample(), choice(k, ["categories", "allowances"]))).toBe("Allowances needs Requests, so add them together.");
  });

  it("a set whose files don't pass, with every app left out", async () => {
    const set = sample();
    (set.files.requests as CapabilityFile).sheets[0]!.titleColumn = "nothing";
    expect(await refused(set, choice(k))).toMatch(/^Requests: /);
  });

  it("some of the apps: those picked, and the company rules whose apps all came", async () => {
    const only = await addSet(sql, who(k), sample(), { apps: ["categories"], slots: { team_leads: [k.id.rita] } });
    expect(only.apps.map((a) => a.name)).toEqual(["Categories"]);
    expect((await companyRules(sql, k.company, k.id.ada)).rules).toEqual([]);
  });
});

describe("the same set gives the same result", () => {
  it("two companies get the same files, apart from their own ids and people", async () => {
    const files = async () => {
      const k = await company();
      const added = await addSet(sql, who(k), sample(), choice(k));
      const names = new Map<string, string>([...added.apps.map((a) => [a.id, `@app:${a.key}`] as [string, string]), [k.id.priya, "priya"], [k.id.rita, "rita"]]);
      const out = await Promise.all(added.apps.map((a) => fileOf(k, a.id)));
      return JSON.parse(JSON.stringify(out).replace(/[0-9a-f-]{36}/g, (m) => names.get(m) ?? m));
    };
    expect(await files()).toEqual(await files());
  });
});

describe("suggestSlots", () => {
  it("suggests people by their job title", () => {
    const people = [
      { id: "a", title: "Office manager" },
      { id: "b", title: "team lead" },
      { id: "c", title: "Designer" },
      { id: "d", title: null },
    ];
    expect(suggestSlots(sample(), people)).toEqual({ approver: ["a"], team_leads: ["b"] });
  });
});
