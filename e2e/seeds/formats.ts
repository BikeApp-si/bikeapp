// A company in India (Bike 1's M26 flows): Fernwood's data in rupees with Indian grouping (12,34,567), dates as
// "14 Nov 2026", the year April to March, as Bike 1's seedFernwoodIndia leaves it.
import { q } from "../../src/tables/ddl.ts";
import { schemaFor } from "../../src/tables/apply.ts";
import { fernwood, type Seed } from "../seed.ts";

const india: Seed = async (sql, address) => {
  const done = await fernwood(sql, address);
  await sql.unsafe(
    `update ${q(schemaFor(address))}.company set country = 'IN', city = 'Bengaluru', address_region = 'KA', currency = 'INR', holiday_country = 'IN', number_grouping = 'indian', date_style = 'dmy', fiscal_year_start = 4`,
  );
  return done;
};

export default { "fernwood-in": india } satisfies Record<string, Seed>;
