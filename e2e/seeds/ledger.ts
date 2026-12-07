// Ledgers (M29): leave kept as a ledger by Customize on one copy; already there, with Stock beside it, on another.
import { fernwood, type Seed } from "../seed.ts";
import { fernwoodWith, leaveLedger, stock } from "../lib/fernwood-extras.ts";

export default {
  "fernwood-29": fernwood,
  "fernwood-29s": fernwoodWith(leaveLedger, stock),
} satisfies Record<string, Seed>;
