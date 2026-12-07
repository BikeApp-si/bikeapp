// The CBSE school set (G3), added to Greenfield Public School, a school in Bengaluru (test/school.ts).
import { seedSchool } from "../../test/school.ts";
import { setupFinished, type Seed } from "../seed.ts";

const school: Seed = async (sql, address) => {
  await seedSchool(sql, address);
  await setupFinished(sql, address);
};

export default { "school-g3": school } satisfies Record<string, Seed>;
