import { z } from "zod";
import { draftRuleBooks } from "../../kernel/plans/draft.ts";
import type { Prompt } from "../prompt.ts";
import { SYSTEM as SYSTEM_7, type LogicInput } from "./logic-writer@7.ts";

// Version 8 (0.7, A6): for a company whose books are started, the logic writer can also raise a draft invoice or bill
// in Accounts from an app's row (draft_in_books), with the chart of accounts it may post to and today's GST rates in
// its input. It proposes the mapping; the kernel checks it against the chart when the rule is saved, a person posts
// each draft, and nothing is ever posted by a rule. A company without books keeps version 7, so its requests stay as
// recorded.

export type LogicBooksInput = LogicInput & {
  books: {
    accounts: { code: string; name: string; kind: string }[]; // income, expense and asset accounts in use, by code
    gstRates: number[]; // per cent, today
  };
};

export const logicBooksOutput = z.object({
  rules: z.array(draftRuleBooks),
  could_not: z.array(z.object({ sentence: z.string(), reason: z.string() })),
});
export type LogicBooksOutput = z.infer<typeof logicBooksOutput>;

const BOOKS = `This company keeps its books in Bike's Accounts. A rule may also raise a draft in them:
- draft_in_books: a draft invoice (to a customer, for a sale) or bill (from a supplier, for a purchase) in Accounts, from the row that ran the rule, once per row. A person in Accounts checks and posts it; a rule never posts, so write "a draft invoice is raised for … to check and post", never that it is sent or posted. Its books field: {"document":"invoice" or "bill","party":the customer's or supplier's name as an expression (a column, or a column one link away),"date":an expression or null for the day the rule runs,"reference":a bill's supplier number as an expression or null,"lines":[{"description":an expression,"amount":the amount before GST as an expression (a money column),"account":the code of an account from the chart below,"hsn":an HSN or SAC code or null,"gst":the GST rate as a per cent}]}. An invoice posts to an income account; a bill to an expense or asset account. Use one of today's GST rates; when the sentence doesn't say the rate, use 18 for services. Every other action has books null.
- When no account in the chart fits, or nothing on the row names the customer or supplier, add the sentence to could_not saying so.`;

const SYSTEM = SYSTEM_7.replace("How to write a rule:", `${BOOKS}\n\nHow to write a rule:`);

export const logicWriterBooks: Prompt<LogicBooksInput, LogicBooksOutput> = {
  name: "logic-writer",
  version: 8,
  model: "large",
  effort: "high",
  maxTokens: 16000,
  structured: false,
  system: SYSTEM,
  schema: logicBooksOutput,
  render(i) {
    const context = JSON.stringify({ company: i.company, people: i.people }, null, 1);
    const chart = i.books.accounts.map((a) => `${a.code} ${a.name} (${a.kind})`).join("\n");
    const message = `Capabilities:\n${JSON.stringify(i.capabilities, null, 1)}\n\nChart of accounts:\n${chart}\n\nGST rates today: ${i.books.gstRates.join(", ")}\n\nSentences:\n${i.sentences.map((s, n) => `${n + 1}. ${s}`).join("\n")}`;
    return { context, message };
  },
};
