import { describe, expect, it } from "vitest";
import type { CapabilityFile } from "../../appfile/file.ts";
import { validateFile } from "../../appfile/validate.ts";
import { notAdditive } from "./additive.ts";
import { spendingLimitsVersion } from "../../../test/fixtures.ts";

// Spending limits on Spend (M30), the part with no compile step: a sheet kept by date stays as it is.

const CAP = "10000000-0000-4000-8000-0000000000d0";
const CATEGORIES = [
  { id: "meals", name: "Meals" },
  { id: "travel", name: "Travel" },
  { id: "other", name: "Other" },
];
const spend: CapabilityFile = {
  name: "Spend",
  icon: "wallet",
  sheets: [
    {
      id: "expenses",
      name: "Expenses",
      kind: "list",
      titleColumn: "what",
      row: { one: "expense", many: "expenses" },
      columns: [
        { id: "what", name: "What for", type: "text", required: true },
        { id: "who", name: "Who", type: "person", required: true, default: { kind: "creator" } },
        { id: "date", name: "Date", type: "date", required: true },
        { id: "amount", name: "Amount", type: "money", required: true },
        { id: "category", name: "Category", type: "choice", options: CATEGORIES },
      ],
    },
  ],
  roles: [{ id: "finance", name: "Finance", members: { kind: "everyone" }, can: ["see", "add", "edit", "delete", "customize"], scope: "all" }],
  rules: [],
  later: [],
};
describe("spending limits from Customize", () => {
  it("keeps a sheet kept by date as it is: not turned into a list, not kept by another column", () => {
    const withLimits = spendingLimitsVersion(spend);
    expect(validateFile(withLimits, { selfId: CAP })).toMatchObject({ ok: true });
    const asList = structuredClone(withLimits);
    asList.sheets.find((s) => s.id === "limits")!.kind = "list";
    delete asList.sheets.find((s) => s.id === "limits")!.dated;
    expect(notAdditive(withLimits, asList)).toEqual(["Spending limits can't stop being kept by date: a sheet kept by date starts as a new sheet."]);
    const rekeyed = structuredClone(withLimits);
    rekeyed.sheets.find((s) => s.id === "limits")!.dated!.from = "until";
    expect(notAdditive(withLimits, rekeyed)).toEqual(["Spending limits would be kept by date another way, which moves data."]);
    const becomes = structuredClone(spend);
    becomes.sheets[0]!.kind = "dated";
    expect(notAdditive(spend, becomes)).toEqual(["Expenses can't become kept by date: a sheet kept by date starts as a new sheet."]);
  });
});
