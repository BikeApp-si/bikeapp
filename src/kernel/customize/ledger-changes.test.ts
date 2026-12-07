import { describe, expect, it } from "vitest";
import type { CapabilityFile } from "../../appfile/file.ts";
import { notAdditive } from "./additive.ts";
import { leaveLedgerVersion } from "../../../test/fixtures.ts";

// A leave ledger on Time off (M29), the part with no compile step: a ledger stays a ledger, kept the same way.

const CAP = "10000000-0000-4000-8000-0000000000cd";
const timeOff: CapabilityFile = {
  name: "Time off",
  icon: "calendar-days",
  sheets: [
    {
      id: "requests",
      name: "Requests",
      kind: "list",
      titleColumn: "who",
      columns: [
        { id: "who", name: "Who", type: "person", required: true },
        { id: "days", name: "Days", type: "number", required: true },
        { id: "status", name: "Status", type: "step" },
      ],
      steps: [{ id: "submitted", name: "Submitted", start: true }, { id: "approved", name: "Approved", end: "final" }],
    },
    {
      id: "balances",
      name: "Balances",
      kind: "list",
      titleColumn: "who",
      columns: [
        { id: "who", name: "Who", type: "person", required: true },
        { id: "allowance", name: "Days a year", type: "days" },
        { id: "used", name: "Used", type: "days" },
        { id: "left", name: "Left", type: "computed", result: "days", expr: { op: "sub", args: [{ col: "allowance" }, { col: "used" }] } },
      ],
    },
  ],
  roles: [],
  rules: [],
  later: [],
};
describe("a leave ledger from Customize", () => {
  it("keeps a ledger a ledger, kept the same way", () => {
    const withLedger = leaveLedgerVersion(timeOff);
    const asList = structuredClone(withLedger);
    asList.sheets.find((s) => s.id === "leave")!.kind = "list";
    delete asList.sheets.find((s) => s.id === "leave")!.ledger;
    expect(notAdditive(withLedger, asList)).toEqual(["Leave entries can't stop being a ledger: a ledger's entries are only added, so it starts as a new sheet."]);
    const floored = structuredClone(withLedger);
    floored.sheets.find((s) => s.id === "leave")!.ledger!.min = 0;
    expect(notAdditive(withLedger, floored)).toEqual(["Leave entries would keep its balance another way, which moves data."]);
    const becomes = structuredClone(timeOff);
    becomes.sheets[1]!.kind = "ledger";
    expect(notAdditive(timeOff, becomes)).toEqual(["Balances can't become a ledger: a ledger's entries are only added, so it starts as a new sheet."]);
  });
});
