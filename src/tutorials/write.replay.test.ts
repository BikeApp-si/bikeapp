import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { seedFernwood, type Fernwood } from "../../test/fernwood-db.ts";
import { connect } from "../db.ts";
import { accessSummary } from "../kernel/access-summary.ts";
import { asPerson } from "../kernel/reads.ts";
import { adminCannot } from "../kernel/tutorial.ts";
import { tutorialFor } from "./write.ts";

// From Bike 1's server/tutorials/write.replay.test.ts. Tutorials with tutorial-writer@3's recorded answers (Bike 1's
// recordings of the same requests) on Fernwood as Bike 1's seed makes it: each matches the reader's access, so Maya
// has no step to approve and Lena has approving and paying.
const sql = connect(process.env.FREEWHEEL_TEST_DATABASE_URL!);
afterAll(() => sql.end());
const C = "t-tutorial-replay";
const NOW = new Date("2026-10-27T15:00:00Z");
let f: Fernwood;

const read = async (who: string, app: string) => {
  const out = await tutorialFor(sql, { company: C, person: f.ids.get(who)!, now: NOW }, f.apps.get(app)!);
  if (!out.ok) throw new Error(out.error);
  return out.state.tutorial;
};

beforeAll(async () => {
  vi.stubEnv("AI_MODEL_LARGE", "claude-sonnet-5-5");
  vi.stubEnv("AI_MODEL_SMALL", "claude-haiku-5-5");
  f = await seedFernwood(sql, C);
}, 120_000);

describe("recorded tutorials", () => {
  it("Maya's Spend: her own expenses, nothing to approve", async () => {
    const t = await read("maya", "Spend");
    expect(t.steps.some((s) => s.does.kind === "move" && /approved|paid/i.test(s.does.step ?? ""))).toBe(false);
    expect(t.steps.map((s) => s.title)).toContain("Add an expense");
  });

  it("Lena's Spend: moving submitted expenses on (her approvals) is hers", async () => {
    const t = await read("lena", "Spend");
    expect(t.steps.filter((s) => s.does.kind === "move").map((s) => s.does.step)).toContain("Approved");
    // An admin's can't names only what nobody can do here (S1): each line a limit her access has.
    const lena = await asPerson(sql, C, f.ids.get("lena")!, NOW, (call) => accessSummary(call, f.apps.get("Spend")!));
    expect(t.cannot.filter((l) => !adminCannot(lena, l))).toEqual([]);
  });

  it("Wade's Customer contracts: adding and moving contracts", async () => {
    const t = await read("wade", "Customer contracts");
    expect(t.steps[0]!.does).toMatchObject({ kind: "add", sheet: "Contracts" });
  });
});
