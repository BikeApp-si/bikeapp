// The employee's pilot day (pilot-employee.spec.ts) on its own copy of Fernwood, so the counts other flows check stay.
import { fernwood, type Seed } from "../seed.ts";

export default { "fernwood-pilot": fernwood } satisfies Record<string, Seed>;
