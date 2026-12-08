// Duplicates and gaps (0.7, S4): Northwind's contract entered twice, the second time as "northwind".
import type { Seed } from "../seed.ts";
import { duplicateContract, fernwoodWith } from "../lib/fernwood-extras.ts";

export default {
  "fernwood-s4": fernwoodWith(duplicateContract),
} satisfies Record<string, Seed>;
