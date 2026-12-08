// Rows that repeat (M32): the office rent written by Customize on one copy; already there, with its rent added, on
// another.
import { fernwood, type Seed } from "../seed.ts";
import { fernwoodWith, officeRent } from "../lib/fernwood-extras.ts";

export default {
  "fernwood-32": fernwood,
  "fernwood-32r": fernwoodWith(officeRent),
} satisfies Record<string, Seed>;
