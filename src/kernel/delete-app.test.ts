import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { CapabilityFile, Rule } from "../appfile/file.ts";
import { connect } from "../db.ts";
import { schemaFor } from "../tables/apply.ts";
import { installApp, setupCompany } from "./company.ts";
import { deleteApp, deleteImpact } from "./delete-app.ts";
import { eventsOf } from "./events.ts";
import { asPerson } from "./reads.ts";
import type { Ctx } from "./write.ts";

// Bike 1's X7 around deleting an app (capabilities.ts deleteImpact, deleteCapability): an app another app links to
// can't be deleted, with the reason; a rule elsewhere that hands work into it stops, in a new version of its app, and
// the dialog lists it as a connection that will be removed.
const sql = connect(process.env.FREEWHEEL_TEST_DATABASE_URL!);
afterAll(() => sql.end());
const C = "t-delete-app";
const ADA = "00000000-0000-4000-8000-0000000d0001";
const NOW = new Date("2026-08-12T15:00:00Z");
const ctx: Ctx = { company: C, person: ADA, way: "screen", today: "2026-08-12", now: NOW };
const impactOf = (app: string) => asPerson(sql, C, ADA, NOW, (call) => deleteImpact(call, app));
const rule = (id: string, r: Omit<Rule, "id" | "text" | "reading" | "enabled">): Rule => ({ id, text: `Hired adds an onboarding plan (${id})`, reading: { when: "w", then: "t" }, enabled: true, ...r });

const list = (name: string, sheet: string, extra: CapabilityFile["sheets"][number]["columns"] = [], rules: Rule[] = []): CapabilityFile => ({
  name,
  icon: "list",
  sheets: [{ id: sheet, name, kind: "list", titleColumn: "name", columns: [{ id: "name", name: "Name", type: "text", required: true }, ...extra] }],
  roles: [{ id: "all", name: "All", members: { kind: "people", people: [ADA] }, can: ["see", "add", "edit"], scope: "all" }],
  rules,
  later: [],
});

beforeAll(async () => {
  await sql.unsafe(`drop schema if exists "${schemaFor(C)}" cascade`);
  await setupCompany(sql, C, [{ id: ADA, name: "Ada Admin", email: "ada@k.example", admin: true }]);
  await installApp(sql, C, { key: "onboarding", id: "onboarding", file: list("Onboarding", "plans") });
  await installApp(sql, C, { key: "vendors", id: "vendors", file: list("Vendors", "vendors") });
  await installApp(sql, C, { key: "orders", id: "orders", file: list("Orders", "orders", [{ id: "vendor", name: "Vendor", type: "link", link: { capability: "vendors", sheet: "vendors" } }]) });
  await installApp(sql, C, {
    key: "hiring",
    id: "hiring",
    file: list("Hiring", "candidates", [], [rule("onboard", { trigger: { kind: "row_created", sheet: "candidates" }, actions: [{ kind: "create_row_in", target: { capability: "onboarding", sheet: "plans" }, map: { name: { col: "name" } } }] })]),
  });
});

describe("deleting an app", () => {
  it("is refused while another app links to it, with the reason", async () => {
    const impact = await impactOf("vendors");
    expect(impact.refused).toBe("Vendors can’t be deleted while Orders links to it in its Vendor column (Orders).");
    await expect(deleteApp(sql, ctx, "vendors", "Vendors")).rejects.toThrow(impact.refused!);
  });

  it("stops the rules that hand work into it, in a new version of their app", async () => {
    expect((await impactOf("onboarding")).connections).toEqual([{ direction: "into", app: "Hiring", text: "Hired adds an onboarding plan (onboard)" }]);
    await deleteApp(sql, ctx, "onboarding", "Onboarding");
    const [hiring] = await sql.unsafe<{ version: number; rules: unknown[] }[]>(
      `select a.version, v.file -> 'rules' as rules from "${schemaFor(C)}".apps a join "${schemaFor(C)}".app_versions v on v.app = a.id and v.version = a.version where a.id = 'hiring'`,
    );
    expect(hiring).toEqual({ version: 2, rules: [] });
    const saved = await eventsOf(sql, C, { event: ["customize.saved"] });
    expect(saved.at(-1)).toMatchObject({ app: "hiring", details: { changes: "Onboarding was deleted, so its connections stop" } });
    await expect(impactOf("onboarding")).rejects.toThrow("That app doesn't exist.");
  });
});
