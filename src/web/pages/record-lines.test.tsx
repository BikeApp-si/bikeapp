import { asApp } from "../../../test/app-role.ts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { CapabilityFile, Sheet } from "../../appfile/file.ts";
import { createApp } from "../../app.tsx";
import { freshCompany, resetAuth } from "../../auth/test-helpers.ts";
import { connect } from "../../db.ts";
import { installApp } from "../../kernel/company.ts";
import { lineTotals } from "../../kernel/query.ts";
import { write } from "../../kernel/write.ts";
import { schemaFor } from "../../tables/apply.ts";
import { Browser, ROOT } from "../test-browser.ts";

// A document's lines in its record panel: the total under them is the line amounts the document adds up, never a
// sum of rates, in the company's own money (a rupee company sees ₹2,88,000, not $3,600).
const sql = connect(process.env.FREEWHEEL_TEST_DATABASE_URL!);
afterAll(() => sql.end());
const app = createApp({ ...asApp(sql), rootHost: ROOT });

function ordersFile(admin: string, total = true): CapabilityFile {
  return {
    name: "Sales orders",
    icon: "shopping-cart",
    sheets: [
      {
        id: "orders",
        name: "Orders",
        kind: "document",
        titleColumn: "number",
        columns: [
          { id: "number", name: "Order", type: "text", required: true },
          ...(total ? [{ id: "total", name: "Total", type: "computed" as const, expr: { sumOf: { sheet: "order_lines", column: "amount" } }, result: "money" as const }] : []),
        ],
      },
      {
        id: "order_lines",
        name: "Order lines",
        kind: "lines",
        parentSheet: "orders",
        row: { one: "line", many: "lines" },
        titleColumn: "item",
        columns: [
          { id: "item", name: "Item", type: "text", required: true },
          { id: "quantity", name: "Quantity", type: "number", required: true },
          { id: "rate", name: "Rate", type: "money", required: true },
          { id: "amount", name: "Amount", type: "computed", expr: { op: "mul", args: [{ col: "quantity" }, { col: "rate" }] }, result: "money" },
        ],
      },
    ],
    roles: [{ id: "owner", name: "Owner", members: { kind: "people", people: [admin] }, can: ["see", "add", "edit", "delete", "move_steps", "customize"], scope: "all" }],
    rules: [],
    later: [],
  };
}

const sheetsOf = (f: CapabilityFile) => [f.sheets[0]!, f.sheets[1]!] as [Sheet, Sheet];

describe("the total under a document's lines", () => {
  it("is the column the document adds up: an order's line Amount, not its Rate", () => {
    const [orders, lines] = sheetsOf(ordersFile("x"));
    expect(lineTotals(orders, lines).map((c) => c.id)).toEqual(["amount"]);
  });

  it("when the document adds nothing up, is still the line amount: a rate that feeds it is left out", () => {
    const [orders, lines] = sheetsOf(ordersFile("x", false));
    expect(lineTotals(orders, lines).map((c) => c.id)).toEqual(["amount"]);
  });

  it("is a plain money column when that is all the lines have", () => {
    const [orders, lines] = sheetsOf(ordersFile("x", false));
    const plain: Sheet = { ...lines, columns: lines.columns.filter((c) => c.id !== "amount") };
    expect(lineTotals(orders, plain).map((c) => c.id)).toEqual(["rate"]);
  });
});

describe("an order's record panel in a rupee company", () => {
  let address = "";
  let order = "";
  let b: Browser;

  beforeAll(async () => {
    await resetAuth(sql, "trln");
    const co = await freshCompany(sql, "trln", "anil@malabar.test");
    address = co.address;
    await sql.unsafe(`update "${schemaFor(address)}".company set country = 'IN', currency = 'INR', number_grouping = 'indian', date_style = 'dmy', fiscal_year_start = 4`);
    await installApp(sql, address, { key: "sales_orders", id: "sales_orders", file: ordersFile(co.personId) });
    const ctx = { company: address, person: co.personId, way: "screen" as const, today: "2026-11-10" };
    order = (await write(sql, ctx, [{ kind: "add", app: "sales_orders", sheet: "orders", values: { number: "SO-1001" } }])).rows[0]!;
    await write(sql, ctx, [
      { kind: "add", app: "sales_orders", sheet: "order_lines", parent: order, values: { item: "Steel sink", quantity: 100, rate: 2_400_00 } },
      { kind: "add", app: "sales_orders", sheet: "order_lines", parent: order, values: { item: "Brass tap", quantity: 40, rate: 1_200_00 } },
    ]);
    b = new Browser(app, "10.50.0.2");
    await b.signIn(address, "anil@malabar.test");
  });

  it("totals the line amounts in rupees, grouped the Indian way", async () => {
    const p = await b.part(address, `/a/sales_orders/row?sheet=orders&row=${order}`);
    const summary = p.html.slice(p.html.indexOf("2 lines"));
    expect(summary.slice(0, 400)).toContain("₹2,88,000");
    expect(summary.slice(0, 400)).not.toContain("₹3,600");
    expect(p.html).not.toMatch(/\$\d/);
  });
});
