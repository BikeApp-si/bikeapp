// The Accounts area (0.7, A2), on Fernwood in India (Bike 1's seedFernwoodIndia): rupees, 12,34,567, "14 Nov 2026",
// April to March. Bike 1 also seeds its report history there for the reports flows; the books' flows don't read it.
import { schemaFor } from "../../src/tables/apply.ts";
import { q } from "../../src/tables/ddl.ts";
import { fernwood, type Seed } from "../seed.ts";

const india: Seed = async (sql, address) => {
  await fernwood(sql, address);
  await sql.unsafe(
    `update ${q(schemaFor(address))}.company set country = 'IN', city = 'Bengaluru', address_region = 'KA', currency = 'INR', holiday_country = 'IN', number_grouping = 'indian', date_style = 'dmy', fiscal_year_start = 4`,
  );
};

export default { "fernwood-a2": india } satisfies Record<string, Seed>;
