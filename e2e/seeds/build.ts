// Step 4 (Bike 1's fernwood-pack): Fernwood with only its founder, before anything is built. Bike 1 seeds it with
// setup done, so Home opens on the message box, not on setup.
import { founderOnly, setupFinished, type Seed } from "../seed.ts";

const pack: Seed = async (sql, address) => {
  await founderOnly(sql, address);
  await setupFinished(sql, address);
};

export default { "fernwood-pack": pack } satisfies Record<string, Seed>;
