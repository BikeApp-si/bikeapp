// Status moves (0.3, M15) on their own copy of Fernwood. Bike 1 shared fernwood-15 with other flows (form tabs,
// inputs, table); here status has its own address so its moves change no other flow's counts.
import { fernwood, type Seed } from "../seed.ts";

export default { "fernwood-15s": fernwood } satisfies Record<string, Seed>;
