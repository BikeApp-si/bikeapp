// The professional services set (G4), added to Kestrel Partners, a consultancy in Ljubljana (test/services-firm.ts).
import { seedServicesFirm } from "../../test/services-firm.ts";
import { setupFinished, type Seed } from "../seed.ts";

const firm: Seed = async (sql, address) => {
  await seedServicesFirm(sql, address);
  await setupFinished(sql, address);
};

export default { "firm-g4": firm } satisfies Record<string, Seed>;
