// Dated sheets (M30): spending limits added by Customize on one copy; already there on another.
import { fernwood, type Seed } from "../seed.ts";
import { fernwoodWith, spendingLimits } from "../lib/fernwood-extras.ts";

export default {
  "fernwood-30": fernwood,
  "fernwood-30s": fernwoodWith(spendingLimits),
} satisfies Record<string, Seed>;
