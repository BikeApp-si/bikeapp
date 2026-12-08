// Step 5 (Bike 1's fernwood-new): Fernwood before Step 5, its five apps without Customer contracts, setup done.
import { seedFernwood } from "../../test/fernwood-db.ts";
import { setupFinished, type Seed } from "../seed.ts";

const beforeStep5: Seed = async (sql, address) => {
  await seedFernwood(sql, address, { contracts: false });
  await setupFinished(sql, address);
};

export default { "fernwood-new": beforeStep5 } satisfies Record<string, Seed>;
