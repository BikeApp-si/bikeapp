// Trees (M28): cost centres added by Customize on one copy; already there, with expenses on them, on another.
import { fernwood, type Seed } from "../seed.ts";
import { costCentres, fernwoodWith } from "../lib/fernwood-extras.ts";

export default {
  "fernwood-28": fernwood,
  "fernwood-28t": fernwoodWith(costCentres),
} satisfies Record<string, Seed>;
