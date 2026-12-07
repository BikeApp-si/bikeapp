import { describe, expect, it } from "vitest";
import { contractsFile, PEOPLE } from "../../../test/fixtures.ts";
import type { Rule } from "../../appfile/file.ts";
import { validateFile } from "../../appfile/validate.ts";

// The form through Customize (0.3, M17b), the part with no compile step: a rule for new rows can't wait for a
// question that's asked only sometimes.

const people = new Set(Object.values(PEOPLE));
const file = () => contractsFile([PEOPLE.wade, PEOPLE.krishna]);

describe("a rule for new rows can't wait for a question asked only sometimes", () => {
  const waits: Rule = {
    id: "signed_with_start",
    text: "A contract added with its start is Signed.",
    reading: { when: "w", then: "t" },
    trigger: { kind: "row_created", sheet: "contracts" },
    condition: { op: "not", args: [{ op: "empty", args: [{ col: "start" }] }] },
    actions: [{ kind: "move_to_step", step: "signed" }],
    enabled: true,
  };
  const withRule = (rule: Rule) => {
    const f = file();
    f.rules = [rule];
    f.sheets[0]!.columns.find((c) => c.id === "start")!.showWhen = { op: "gt", args: [{ col: "value" }, 5_000_000] };
    const r = validateFile(f, { people });
    return r.ok ? "" : r.errors.join(" ");
  };
  it("is refused with the reason, so the AI changes the rule with it", () => {
    expect(withRule(waits)).toMatch(/waits for Start to be filled in, but Start is asked only sometimes/);
  });
  it("is fine once the rule also says what happens when it isn't asked", () => {
    expect(withRule({ ...waits, condition: { op: "or", args: [waits.condition!, { op: "lte", args: [{ col: "value" }, 5_000_000] }] } })).toBe("");
  });
});
