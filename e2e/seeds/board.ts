// Board view and grouping (Bike 1's M20 flows), on their own copy of Fernwood.
import { fernwood, type Seed } from "../seed.ts";

export default { "fernwood-20": fernwood } satisfies Record<string, Seed>;
