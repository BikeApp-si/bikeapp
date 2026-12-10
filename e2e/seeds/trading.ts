// A small trading company in India, for the blog's industry post (blog-shots.spec.ts): Malabar Hardware Distributors,
// a made-up wholesaler of kitchen and bathroom fittings in Kochi, Kerala, with five people. Two apps written as an app
// file would be (Stock: items and a stock ledger that never goes below zero; Sales orders: customers, orders and their
// lines, from New to Delivered), and its books in Accounts for India, started in Kerala: November 2026's invoices
// within Kerala and to Tamil Nadu, a bill from Maharashtra, a receipt, and in December an order delivered, so the draft
// invoice its rule raised waits in the Inbox. Every name, number and tax number is invented.
import { randomUUID } from "node:crypto";
import type postgres from "postgres";
import type { CapabilityFile, Rule } from "../../src/appfile/file.ts";
import { applyCustomize } from "../../src/kernel/customize/apply.ts";
import { inBooks, setBooksRole, type Tx, type Who } from "../../src/books/access.ts";
import { listAccounts, startBooks } from "../../src/books/accounts.ts";
import { openAmounts, postNewDocument } from "../../src/books/documents.ts";
import { saveParty } from "../../src/books/parties.ts";
import { recordPayment } from "../../src/books/payments.ts";
import { changeBookSettings } from "../../src/books/setup.ts";
import { installApps, setupCompany } from "../../src/kernel/company.ts";
import { toSpec, type DraftTile } from "../../src/kernel/dashboard/spec.ts";
import { saveDashboard, saveDraft } from "../../src/kernel/dashboard/store.ts";
import { asPerson } from "../../src/kernel/reads.ts";
import { visibleFiles } from "../../src/kernel/report/run.ts";
import { write, type Op } from "../../src/kernel/write.ts";
import { gstinCheckChar } from "../../src/lib/india.ts";
import { schemaFor } from "../../src/tables/apply.ts";
import { q } from "../../src/tables/ddl.ts";
import { setupFinished, type Seed } from "../seed.ts";

const DOMAIN = "malabar.test";
const gstin = (first14: string) => first14 + gstinCheckChar(first14);
const at = (day: string, time = "10:00") => new Date(`${day}T${time}:00+05:30`);

const trading: Seed = async (sql: postgres.Sql, address: string) => {
  const S = q(schemaFor(address));
  const PEOPLE = [
    ["anil", "Anil Mathew", "Owner", "Leadership"],
    ["deepa", "Deepa Nair", "Accountant", "Accounts"],
    ["suresh", "Suresh Kumar", "Sales, Kerala", "Sales"],
    ["joseph", "Joseph Thomas", "Sales, Tamil Nadu", "Sales"],
    ["fathima", "Fathima Rahman", "Warehouse lead", "Warehouse"],
  ] as const;
  const ids = new Map<string, string>(PEOPLE.map(([u]) => [u, randomUUID()]));
  const id = (u: string) => ids.get(u)!;
  await setupCompany(
    sql,
    address,
    PEOPLE.map(([u, name]) => ({ id: id(u), name, email: `${u}@${DOMAIN}`, admin: u === "anil", ...(u === "anil" ? {} : { manager: id("anil") }) })),
    { timeZone: "Asia/Kolkata" },
  );
  for (const [u, , title, team] of PEOPLE) await sql.unsafe(`update ${S}.people set title = $2, team = $3 where id = $1`, [id(u), title, team]);
  await sql.unsafe(
    `update ${S}.company set name = 'Malabar Hardware Distributors', short_name = 'Malabar', country = 'IN', city = 'Kochi', address_region = 'KL', currency = 'INR', holiday_country = 'IN', number_grouping = 'indian', date_style = 'dmy', fiscal_year_start = 4`,
  );

  const stockId = randomUUID();
  const ordersId = randomUUID();
  const stock: CapabilityFile = {
    name: "Stock",
    icon: "package",
    description: "What we sell, and every box in and out",
    sheets: [
      {
        id: "items",
        name: "Items",
        kind: "list",
        row: { one: "item", many: "items" },
        addAction: "New item",
        titleColumn: "name",
        columns: [
          { id: "name", name: "Item", type: "text", required: true, unique: true },
          { id: "hsn", name: "HSN", type: "text" },
          { id: "unit", name: "Unit", type: "choice", options: [{ id: "piece", name: "Piece" }, { id: "box", name: "Box" }, { id: "length", name: "Length" }] },
          { id: "price", name: "Price", type: "money" },
          { id: "on_hand", name: "On hand", type: "computed", expr: { balanceOf: { sheet: "moves" } }, result: "number" },
          { id: "reorder_at", name: "Reorder at", type: "number", min: 0 },
        ],
      },
      {
        id: "moves",
        name: "Stock moves",
        kind: "ledger",
        ledger: { account: "item", amount: "quantity", balance: "after", reverses: "reverses", min: 0 },
        row: { one: "stock move", many: "stock moves" },
        addAction: "Record a stock move",
        titleColumn: "entry",
        sort: { column: "on", dir: "desc" },
        columns: [
          { id: "entry", name: "Entry", type: "text", required: true },
          { id: "item", name: "Item", type: "link", required: true, link: { sheet: "items" } },
          { id: "quantity", name: "Quantity", type: "number", required: true },
          { id: "on", name: "On", type: "date", default: { kind: "today" } },
          { id: "reverses", name: "Reverses", type: "link", link: { sheet: "moves" } },
          { id: "after", name: "On hand after", type: "number" },
        ],
      },
    ],
    roles: [
      { id: "stock_keepers", name: "Owner and warehouse", members: { kind: "people", people: [id("anil"), id("fathima")] }, can: ["see", "add", "edit", "customize"], scope: "all" },
      { id: "others", name: "Sales and accounts", members: { kind: "people", people: [id("deepa"), id("suresh"), id("joseph")] }, can: ["see"], sheets: ["items"], scope: "all" },
    ],
    rules: [
      {
        id: "reorder_digest",
        text: "Every morning at 9, email Anil the items at or below their reorder level.",
        reading: { when: "Every day at 09:00", then: "Anil gets one email listing the items at or below their reorder level" },
        trigger: { kind: "repeats", sheet: "items", every: { unit: "day" }, hour: 9 },
        condition: { op: "lte", args: [{ col: "on_hand" }, { col: "reorder_at" }] },
        actions: [{ kind: "digest", people: [id("anil")], columns: ["name", "on_hand", "reorder_at"], title: "Items to reorder today" }],
        enabled: true,
      },
    ],
    later: [],
  };
  const orders: CapabilityFile = {
    name: "Sales orders",
    icon: "truck",
    description: "Customers, their orders, and each order from New to Delivered",
    sheets: [
      {
        id: "orders",
        name: "Orders",
        kind: "document",
        row: { one: "order", many: "orders" },
        addAction: "New order",
        titleColumn: "number",
        sort: { column: "order_date", dir: "desc" },
        columns: [
          { id: "number", name: "Order", type: "text", required: true, unique: true },
          { id: "customer", name: "Customer", type: "link", required: true, link: { sheet: "customers", pick: true } },
          { id: "order_date", name: "Ordered on", type: "date", default: { kind: "today" } },
          { id: "salesperson", name: "Salesperson", type: "person", default: { kind: "creator" } },
          { id: "total", name: "Total", type: "computed", expr: { sumOf: { sheet: "order_lines", column: "amount" } }, result: "money" },
          { id: "status", name: "Status", type: "step" },
        ],
        steps: [
          { id: "new", name: "New", start: true, tone: "grey" },
          { id: "confirmed", name: "Confirmed", tone: "blue", button: "Confirm" },
          { id: "packed", name: "Packed", tone: "violet", button: "Mark packed" },
          { id: "dispatched", name: "Dispatched", tone: "orange", button: "Dispatch" },
          { id: "delivered", name: "Delivered", end: "final", tone: "done", button: "Mark delivered" },
          { id: "cancelled", name: "Cancelled", end: "exit", tone: "grey", button: "Cancel order" },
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
          { id: "item", name: "Item", type: "link", required: true, link: { capability: stockId, sheet: "items", pick: true } },
          { id: "quantity", name: "Quantity", type: "number", required: true, min: 1 },
          { id: "rate", name: "Rate", type: "money", required: true },
          { id: "amount", name: "Amount", type: "computed", expr: { op: "mul", args: [{ col: "quantity" }, { col: "rate" }] }, result: "money" },
        ],
      },
      {
        id: "customers",
        name: "Customers",
        kind: "list",
        row: { one: "customer", many: "customers" },
        addAction: "New customer",
        titleColumn: "name",
        columns: [
          { id: "name", name: "Customer", type: "text", required: true, unique: true },
          { id: "city", name: "City", type: "text" },
          { id: "state", name: "State", type: "choice", options: [{ id: "kerala", name: "Kerala" }, { id: "tamil_nadu", name: "Tamil Nadu" }] },
          { id: "gstin", name: "GSTIN", type: "text" },
          { id: "owner", name: "Salesperson", type: "person" },
        ],
      },
    ],
    roles: [
      { id: "owner", name: "Owner and accounts", members: { kind: "people", people: [id("anil"), id("deepa")] }, can: ["see", "add", "edit", "delete", "move_steps", "customize"], scope: "all" },
      {
        id: "sales",
        name: "Sales",
        members: { kind: "people", people: [id("suresh"), id("joseph")] },
        can: ["see", "add", "edit", "move_steps"],
        moveFrom: ["new"],
        scope: "own",
        scopeColumns: { orders: { column: "salesperson" }, customers: { column: "owner" } },
      },
      { id: "warehouse", name: "Warehouse", members: { kind: "people", people: [id("fathima")] }, can: ["see", "move_steps"], moveFrom: ["confirmed", "packed", "dispatched"], sheets: ["orders", "order_lines"], scope: "all" },
    ],
    rules: [
      {
        id: "to_warehouse",
        text: "A confirmed order waits on Fathima to pack it.",
        reading: { when: "An order is Confirmed", then: "It waits on Fathima to pack and dispatch it" },
        trigger: { kind: "enters_step", sheet: "orders", step: "confirmed" },
        actions: [{ kind: "ask_person", step: "confirmed", person: id("fathima"), label: "Pack the order" }],
        enabled: true,
      },
    ],
    later: [],
  };
  await installApps(sql, address, [{ key: "stock", id: stockId, file: stock }, { key: "sales_orders", id: ordersId, file: orders }], id("anil"), at("2026-11-02", "09:00"));
  await setupFinished(sql, address, "2026-11-02T03:30:00Z");

  const run = async (user: string, day: string, ops: Op[]) => (await write(sql, { company: address, person: id(user), way: "screen", today: day, now: at(day) }, ops)).rows;

  // The items and their opening stock.
  const ITEMS: [string, string, string, number, number, number][] = [
    ["Steel sink, single bowl", "7324", "piece", 3_450_00, 40, 15],
    ["Steel sink, double bowl", "7324", "piece", 5_900_00, 18, 10],
    ["Brass kitchen tap", "8481", "piece", 1_850_00, 60, 20],
    ["Wall mixer", "8481", "piece", 2_700_00, 12, 15],
    ["Cabinet hinge, box of 10", "8302", "box", 640_00, 90, 30],
    ["Drawer channel, pair", "8302", "piece", 420_00, 150, 40],
    ["PVC pipe 1 in, 3 m", "3917", "length", 260_00, 300, 100],
  ];
  const item = new Map<string, string>();
  for (const [name, hsn, unit, price, , reorder_at] of ITEMS) item.set(name, (await run("fathima", "2026-11-02", [{ kind: "add", app: "stock", sheet: "items", values: { name, hsn, unit, price, reorder_at } }]))[0]!);
  for (const [name, , , , opening] of ITEMS) await run("fathima", "2026-11-02", [{ kind: "add", app: "stock", sheet: "moves", values: { entry: "Opening stock", item: item.get(name), quantity: opening, on: "2026-11-02" } }]);

  // Customers: two in Kerala for Suresh, two in Tamil Nadu for Joseph.
  const CUSTOMERS: [string, string, string, string, string][] = [
    ["Cochin Home Centre", "Kochi", "kerala", gstin("32AAFCC4417M1Z"), "suresh"],
    ["Thrissur Builders Supply", "Thrissur", "kerala", gstin("32AABFT2290Q1Z"), "suresh"],
    ["Coimbatore Kitchen World", "Coimbatore", "tamil_nadu", gstin("33AAGFC7731L1Z"), "joseph"],
    ["Madurai Fittings", "Madurai", "tamil_nadu", gstin("33AAHFM5518D1Z"), "joseph"],
  ];
  const customer = new Map<string, string>();
  for (const [name, city, state, tax, owner] of CUSTOMERS) customer.set(name, (await run("anil", "2026-11-02", [{ kind: "add", app: "sales_orders", sheet: "customers", values: { name, city, state, gstin: tax, owner: id(owner) } }]))[0]!);

  // The books: India, Kerala, Deepa as the accountant, the customers and a supplier with their GSTINs.
  const w: Who = { company: address, person: id("anil"), now: at("2026-11-02", "09:30") };
  const as = <T,>(fn: (tx: Tx, w: Who) => Promise<T>) => inBooks(sql, w, fn);
  await as((tx, w) => startBooks(tx, w, "india"));
  await as((tx, w) => changeBookSettings(tx, w, { region: "32", taxNumber: gstin("32AAMFM4821K1Z") }));
  await as((tx, w) => setBooksRole(tx, w, id("deepa"), "accountant"));
  const parties = await as(async (tx, w) => {
    const ids = new Map<string, string>();
    for (const [name, , state, tax] of CUSTOMERS) ids.set(name, (await saveParty(tx, w, "customer", { name, region: state === "kerala" ? "32" : "33", taxNumber: tax })).id);
    ids.set("Kitchenline Industries", (await saveParty(tx, w, "supplier", { name: "Kitchenline Industries", region: "27", taxNumber: gstin("27AACCK6120F1Z") })).id);
    return ids;
  });

  // Orders: each added by its salesperson with its lines, then moved on by the warehouse.
  const order = async (number: string, cust: string, who: string, day: string, lines: [string, number][]) => {
    const [row] = await run(who, day, [{ kind: "add", app: "sales_orders", sheet: "orders", values: { number, customer: customer.get(cust), order_date: day } }]);
    for (const [name, quantity] of lines) {
      const price = ITEMS.find((i) => i[0] === name)![3];
      await run(who, day, [{ kind: "add", app: "sales_orders", sheet: "order_lines", parent: row!, values: { item: item.get(name), quantity, rate: price } }]);
    }
    return row!;
  };
  const move = (row: string, step: string, who: string, day: string) => run(who, day, [{ kind: "move", app: "sales_orders", sheet: "orders", row, step }]);
  const out = (number: string, day: string, lines: [string, number][]) =>
    run("fathima", day, lines.map(([name, quantity]) => ({ kind: "add", app: "stock", sheet: "moves", values: { entry: `Out for ${number}`, item: item.get(name), quantity: -quantity, on: day } }) as Op));
  // Walk an order to a step, taking its goods out of stock when it's dispatched.
  const STEPS = ["confirmed", "packed", "dispatched", "delivered"];
  const walk = async (row: string, number: string, lines: [string, number][], to: string, days: string[], seller: string) => {
    for (const [i, step] of STEPS.slice(0, STEPS.indexOf(to) + 1).entries()) {
      await move(row, step, step === "confirmed" ? seller : "fathima", days[i]!);
      if (step === "dispatched") await out(number, days[i]!, lines);
    }
  };

  // November: four orders, delivered and invoiced (posted by Deepa below, before the rule's drafts were the way).
  const NOV: [string, string, string, string, [string, number][]][] = [
    ["SO-1041", "Cochin Home Centre", "suresh", "2026-11-04", [["Steel sink, single bowl", 10], ["Brass kitchen tap", 10]]],
    ["SO-1042", "Coimbatore Kitchen World", "joseph", "2026-11-06", [["Steel sink, double bowl", 4], ["Cabinet hinge, box of 10", 25]]],
    ["SO-1043", "Thrissur Builders Supply", "suresh", "2026-11-12", [["PVC pipe 1 in, 3 m", 120], ["Drawer channel, pair", 40]]],
    ["SO-1044", "Madurai Fittings", "joseph", "2026-11-18", [["Brass kitchen tap", 20], ["Wall mixer", 6]]],
  ];
  const plus = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
  for (const [number, cust, who, day, lines] of NOV) {
    const row = await order(number, cust, who, day, lines);
    await walk(row, number, lines, "delivered", [day, plus(day, 1), plus(day, 2), plus(day, 4)], who);
  }

  // On Dec 1 Anil adds, in Customize, the rule that a delivered order raises a draft invoice (November's were typed in
  // Accounts by Deepa, below).
  const INVOICE_DELIVERED: Rule = {
    id: "invoice_delivered",
    text: "When an order is delivered, raise a draft invoice to its customer for its total, at 18% GST.",
    reading: { when: "An order reaches Delivered", then: "A draft invoice to its customer is raised, for Accounts to check and post" },
    trigger: { kind: "enters_step", sheet: "orders", step: "delivered" },
    actions: [{ kind: "draft_in_books", document: "invoice", party: { col: "name", via: "customer" }, lines: [{ description: { col: "number" }, amount: { col: "total" }, account: "4100", gstRate: 1800 }] }],
    enabled: true,
  };
  await applyCustomize(sql, { company: address, person: id("anil"), way: "screen", today: "2026-12-01", now: at("2026-12-01", "09:00") }, ordersId, [{ kind: "set_rule", rule: INVOICE_DELIVERED }], {
    basedOn: 1,
    words: ["Delivered orders raise draft invoices"],
  });

  // December: orders at every step, and SO-1047 delivered on Dec 8, so its draft invoice waits for Deepa.
  const DEC: [string, string, string, string, [string, number][], string | null][] = [
    ["SO-1045", "Cochin Home Centre", "suresh", "2026-12-01", [["Steel sink, double bowl", 6], ["Wall mixer", 4]], "dispatched"],
    ["SO-1046", "Madurai Fittings", "joseph", "2026-12-02", [["Cabinet hinge, box of 10", 40], ["Drawer channel, pair", 60]], "packed"],
    ["SO-1047", "Coimbatore Kitchen World", "joseph", "2026-12-03", [["Steel sink, single bowl", 12], ["Brass kitchen tap", 12]], "delivered"],
    ["SO-1048", "Thrissur Builders Supply", "suresh", "2026-12-07", [["PVC pipe 1 in, 3 m", 80], ["Steel sink, single bowl", 8]], "confirmed"],
    ["SO-1049", "Cochin Home Centre", "suresh", "2026-12-09", [["Cabinet hinge, box of 10", 15], ["Brass kitchen tap", 6]], null],
    ["SO-1050", "Coimbatore Kitchen World", "joseph", "2026-12-09", [["Wall mixer", 2]], null],
  ];
  for (const [number, cust, who, day, lines, to] of DEC) {
    const row = await order(number, cust, who, day, lines);
    if (to) await walk(row, number, lines, to, [day, plus(day, 1), plus(day, 2), plus(day, 5)], who);
  }

  // The owner's Sales dashboard, its tiles as the dashboard designer writes them (report queries, never a number),
  // saved for everyone: every number is worked out by Bike for whoever opens it.
  const ordersSheet = { capability: "Sales orders", sheet: "Orders" };
  const base = { join: [], where: null, group_by: [], computed: [], order_by: [], limit: null };
  const open = JSON.stringify({ op: "not", args: [{ op: "in", args: [{ col: "Orders.Status" }, "Delivered", "Cancelled"] }] });
  const tiles: DraftTile[] = [
    { kind: "kpi", title: "Open orders", size: "small", value: "Open orders", compare: null, series: [], query: { ...base, from: [ordersSheet], where: open, measures: [{ fn: "count", source: "Orders", column: null, where: null, as: "Open orders", hidden: false }] } },
    { kind: "kpi", title: "Open order value", size: "small", value: "Value", compare: null, series: [], query: { ...base, from: [ordersSheet], where: open, measures: [{ fn: "sum", source: "Orders", column: "Orders.Total", where: null, as: "Value", hidden: false }] } },
    {
      kind: "kpi",
      title: "Ordered this month",
      size: "small",
      value: "Ordered",
      compare: "Last month",
      series: [],
      query: {
        ...base,
        from: [ordersSheet],
        where: JSON.stringify({ op: "between", args: [{ col: "Orders.Ordered on" }, { op: "date_add", args: [{ ref: "today" }, -2, "months"] }, { ref: "today" }] }),
        group_by: [{ column: "Orders.Ordered on", by: "month" }],
        measures: [{ fn: "sum", source: "Orders", column: "Orders.Total", where: null, as: "Ordered", hidden: false }],
      },
    },
    { kind: "bar", title: "Open orders by status", size: "medium", value: null, compare: null, series: [{ column: "Orders", role: "measure" }], query: { ...base, from: [ordersSheet], where: open, group_by: [{ column: "Orders.Status", by: "value" }], measures: [{ fn: "count", source: "Orders", column: null, where: null, as: "Orders", hidden: false }] } },
    { kind: "bar", title: "Ordered by salesperson", size: "medium", value: null, compare: null, series: [{ column: "Ordered", role: "measure" }], query: { ...base, from: [ordersSheet], group_by: [{ column: "Orders.Salesperson", by: "value" }], measures: [{ fn: "sum", source: "Orders", column: "Orders.Total", where: null, as: "Ordered", hidden: false }] } },
    {
      kind: "table",
      title: "Biggest open orders",
      size: "large",
      value: null,
      compare: null,
      series: [],
      query: {
        ...base,
        from: [ordersSheet],
        where: open,
        group_by: [{ column: "Orders.Order", by: "value" }],
        measures: [
          { fn: "first", source: "Orders", column: "Orders.Customer", where: null, as: "Customer", hidden: false },
          { fn: "first", source: "Orders", column: "Orders.Status", where: null, as: "Status", hidden: false },
          { fn: "sum", source: "Orders", column: "Orders.Total", where: null, as: "Total", hidden: false },
        ],
        order_by: [{ column: "Total", dir: "desc" }],
        limit: 5,
      },
    },
  ];
  const made = toSpec(tiles);
  if (!made.spec) throw new Error(made.problems.join("\n"));
  const spec = made.spec;
  const when = at("2026-12-09", "18:00");
  const visible = await asPerson(sql, address, id("anil"), when, visibleFiles);
  await sql.begin(async (tx) => {
    const dw = { company: address, person: id("anil"), now: when };
    const prompt = "A sales dashboard: open orders and their value, what we ordered this month against last, open orders by status, sales by salesperson, and the biggest open orders.";
    const draft = await saveDraft(tx, dw, { dashboard: null, prompt, title: "Sales", spec });
    await saveDashboard(tx, dw, draft, true, visible);
  });

  // November's books: the four orders invoiced, a bill for stock from Maharashtra, and Cochin Home Centre's receipt.
  await inBooks(sql, { company: address, person: id("deepa"), now: at("2026-11-30", "17:00") }, async (tx, w) => {
    const acc = new Map((await listAccounts(tx, w)).map((a) => [a.code, a.id]));
    const invoiced: string[] = [];
    for (const [number, cust, , day, lines] of NOV) {
      const doc = await postNewDocument(tx, w, {
        kind: "invoice",
        partyId: parties.get(cust)!,
        date: plus(day, 4),
        memo: number,
        lines: lines.map(([name, quantity]) => {
          const it = ITEMS.find((i) => i[0] === name)!;
          return { description: name, itemCode: it[1], quantity, price: it[3], taxRate: 1800, accountId: acc.get("4100")! };
        }),
      });
      invoiced.push(doc.id);
    }
    await postNewDocument(tx, w, {
      kind: "bill",
      partyId: parties.get("Kitchenline Industries")!,
      date: "2026-11-20",
      partyRef: "KL/26-27/0388",
      lines: [
        { description: "Steel sink, single bowl", itemCode: "7324", quantity: 30, price: 2_400_00, taxRate: 1800, accountId: acc.get("5100")! },
        { description: "Brass kitchen tap", itemCode: "8481", quantity: 40, price: 1_200_00, taxRate: 1800, accountId: acc.get("5100")! },
      ],
    });
    const open = await openAmounts(tx, w, [invoiced[0]!]);
    await recordPayment(tx, w, { kind: "receipt", partyId: parties.get("Cochin Home Centre")!, date: "2026-11-25", accountId: acc.get("1110")!, amount: open.get(invoiced[0]!)!, allocations: [{ documentId: invoiced[0]!, amount: open.get(invoiced[0]!)! }] });
  });
};

export default { "malabar-shots": trading } satisfies Record<string, Seed>;
