// Working in the table (Bike 1's M18 flows) on their own copy of Fernwood. Bike 1 shares fernwood-15 with the status,
// form-tabs and inputs flows; here it is fernwood-15t, so no other spec's changes move these counts. fernwood-t1: the
// table's look on Chats (table-look.spec.ts) needs a chat of Wade's, which Fernwood's seed doesn't have here.
import { startChat } from "../../src/kernel/chats.ts";
import { schemaFor } from "../../src/tables/apply.ts";
import { q } from "../../src/tables/ddl.ts";
import { fernwood, type Seed } from "../seed.ts";

const withChat: Seed = async (sql, address) => {
  await fernwood(sql, address);
  const [wade] = await sql.unsafe<{ id: string }[]>(`select id from ${q(schemaFor(address))}.people where email = 'wade@fernwood.dev'`);
  await sql.begin((tx) => startChat(tx, { company: address, person: wade!.id, now: new Date("2026-10-26T15:02:00Z") }, "report", { text: "Show spend by team this quarter against each team’s budget." }));
};

export default { "fernwood-15t": fernwood, "fernwood-t1": withChat } satisfies Record<string, Seed>;
