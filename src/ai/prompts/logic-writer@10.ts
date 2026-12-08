import { z } from "zod";
import { draftRuleBooksN3 } from "../../kernel/plans/draft.ts";
import type { Prompt } from "../prompt.ts";
import { logicWriterBooks as writer8, type LogicBooksInput } from "./logic-writer@8.ts";
import { withDigest } from "./logic-writer@9.ts";

// Version 10 (N3, Dec 6): version 8, for a company whose books are started, with version 9's rules every day, at an
// hour, and the digest. For Customize only; building apps keeps version 8.

export const logicBooksOutputN3 = z.object({
  rules: z.array(draftRuleBooksN3),
  could_not: z.array(z.object({ sentence: z.string(), reason: z.string() })),
});
export type LogicBooksOutputN3 = z.infer<typeof logicBooksOutputN3>;

export const logicWriterBooksN3: Prompt<LogicBooksInput, LogicBooksOutputN3> = {
  ...writer8,
  version: 10,
  system: withDigest(writer8.system),
  schema: logicBooksOutputN3,
};
