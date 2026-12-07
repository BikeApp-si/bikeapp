// The record, the Data tab's inputs and forms, and lines in a record (record, inputs, form-tabs, lines, forms-look):
// Fernwood copies at Bike 1's addresses. fernwood-15 asks for a receipt only over $75, as Bike 1's seedReceiptOver75
// saves it: a new version of Spend, made through Customize as an admin would.
import type postgres from "postgres";
import type { CapabilityFile } from "../../src/appfile/file.ts";
import { applyCustomize } from "../../src/kernel/customize/apply.ts";
import { schemaFor } from "../../src/tables/apply.ts";
import { q } from "../../src/tables/ddl.ts";
import { fernwood, type Seed } from "../seed.ts";

const receiptOver75: Seed = async (sql: postgres.Sql, address: string) => {
  await fernwood(sql, address);
  const S = q(schemaFor(address));
  const [spend] = await sql.unsafe<{ id: string; version: number; file: CapabilityFile }[]>(
    `select a.id, a.version, v.file from ${S}.apps a join ${S}.app_versions v on v.app = a.id and v.version = a.version where v.file->>'name' = 'Spend'`,
  );
  const [wade] = await sql.unsafe<{ id: string }[]>(`select id from ${S}.people where email = 'wade@fernwood.dev'`);
  const rule = structuredClone(spend!.file.rules.find((r) => r.id === "added_with_receipt")!);
  rule.text = "An expense added with its receipt, or under $75, is Submitted.";
  rule.reading = { when: "An expense is added with its receipt, or under $75", then: "It moves to Submitted" };
  rule.condition = {
    op: "and",
    args: [
      { op: "eq", args: [{ col: "status" }, "needs_receipt"] },
      { op: "or", args: [{ op: "not", args: [{ op: "empty", args: [{ col: "receipt" }] }] }, { op: "lte", args: [{ col: "amount" }, 7500] }] },
    ],
  };
  const today = new Date().toISOString().slice(0, 10);
  await applyCustomize(
    sql,
    { company: address, person: wade!.id, way: "screen", today, now: new Date() },
    spend!.id,
    [
      { kind: "set_show_when", sheet: "expenses", column: "receipt", showWhen: { op: "gt", args: [{ col: "amount" }, 7500] } },
      { kind: "set_rule", rule },
    ],
    { basedOn: spend!.version, words: ["Ask for a receipt only when the amount is over $75"] },
  );
};

export default {
  "fernwood-22": fernwood,
  "fernwood-15": receiptOver75,
  "fernwood-s1": fernwood,
  "fernwood-shots": fernwood,
} satisfies Record<string, Seed>;
