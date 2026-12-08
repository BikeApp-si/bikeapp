// A data move (moves.spec.ts) on fernwood-27: Bike 1's seedCustomers, a Customers app with every customer typed on
// Fernwood's contracts but Quill Media, so turning Customer into a link is refused for that one contract until Quill
// Media is added.
import { randomUUID } from "node:crypto";
import { installApp } from "../../src/kernel/company.ts";
import { write } from "../../src/kernel/write.ts";
import { fernwood, type Seed } from "../seed.ts";

const TODAY = new Date("2026-10-27T15:00:00Z");

const customers: Seed = async (sql, address) => {
  const { ids } = (await fernwood(sql, address)) as { ids: Map<string, string> };
  const wade = ids.get("wade")!;
  const app = randomUUID();
  await installApp(
    sql,
    address,
    {
      key: "customers",
      id: app,
      file: {
        name: "Customers",
        icon: "building-2",
        sheets: [{ id: "customers", name: "Customers", kind: "list", row: { one: "customer", many: "customers" }, addAction: "New customer", titleColumn: "name", columns: [{ id: "name", name: "Name", type: "text", required: true }, { id: "website", name: "Website", type: "url" }] }],
        roles: [{ id: "managers", name: "Customer managers", members: { kind: "people", people: [wade] }, can: ["see", "add", "edit", "delete", "customize"], scope: "all" }],
        rules: [],
        later: [],
      },
    },
    wade,
    TODAY,
  );
  for (const name of ["Northwind", "Acme Health", "Pinecone Labs", "Orbit Health", "Brightline", "Kova", "Lumen Retail", "Harbor Logistics", "Sable Analytics", "Fieldstone", "Cedar Freight"])
    await write(sql, { company: address, person: wade, way: "screen", today: "2026-10-27", now: TODAY }, [{ kind: "add", app, sheet: "customers", values: { name } }]);
};

export default { "fernwood-27": customers } satisfies Record<string, Seed>;
