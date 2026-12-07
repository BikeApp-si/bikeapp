import { z } from "zod";
import { draftRuleN3 } from "../../kernel/plans/draft.ts";
import type { Prompt } from "../prompt.ts";
import { SYSTEM as SYSTEM_7, logicWriter as writer7, type LogicInput } from "./logic-writer@7.ts";

// Version 9 (N3, Dec 6), for Customize only: a rule may repeat every day, at an hour, and send a digest, one email
// listing the rows its condition holds for ("every morning at 7, email Priya the open deals whose next action is
// today or earlier"), instead of one email per row. Building apps keeps version 7, so its requests stay as recorded.

export const logicOutputN3 = z.object({
  rules: z.array(draftRuleN3),
  could_not: z.array(z.object({ sentence: z.string(), reason: z.string() })),
});
export type LogicOutputN3 = z.infer<typeof logicOutputN3>;

export const DIGEST = `- A rule may also repeat every day: every {"unit":"day","weekday":null,"day":null,"month":null}. trigger.hour is the hour it runs, 6 to 22 in the company's time ("at 7" is 7; "every morning" with no hour is 7), or null for 06:00. Every repeating rule has hour.
- digest: one email to the people it names, listing the rows of the rule's sheet its condition holds for today, each person only the rows they may see; on a day with none, no email. Use it when a sentence asks for a list, a summary or a digest on a schedule ("every morning email Priya the deals due today"), never one email per row. A digest is the rule's only action, on a rule that repeats every day, on the sheet the rows are in; its condition says which rows (with {"ref":"today"}; a row still open is one not at an end step: compare its step column with the end steps). Its digest field: {"people":[work emails],"columns":[up to 6 column names shown beside each row's title],"title":"a short title, such as Deals due"}. Every other action has digest null, and every other rule has hour null when it doesn't repeat.
  For "Every morning at 7, email Wade the open deals whose next action is today or earlier.": {"capability":"Sales pipeline","sheet":"Deals","trigger":{"kind":"repeats","step":null,"field":null,"date":null,"offset_days":null,"every":{"unit":"day","weekday":null,"day":null,"month":null},"hour":7,"starts":null,"ends":null},"condition":"{\\"op\\":\\"and\\",\\"args\\":[{\\"op\\":\\"lte\\",\\"args\\":[{\\"col\\":\\"Next action\\"},{\\"ref\\":\\"today\\"}]},{\\"op\\":\\"not\\",\\"args\\":[{\\"op\\":\\"in\\",\\"args\\":[{\\"col\\":\\"Status\\"},\\"Won\\",\\"Lost\\"]}]}]}","actions":[{"kind":"digest","digest":{"people":["wade@fernwood.dev"],"columns":["Company","Next action","Status"],"title":"Deals due"}, …every other field null or empty}], with its text, when ("Every day at 7:00") and then ("Wade gets one email listing the open deals whose next action is today or earlier").`;

const AT = "- condition: an expression that must hold for the rule to act, or null.";
if (!SYSTEM_7.includes(AT)) throw new Error("logic-writer@9: version 7's text changed.");
export const withDigest = (system: string) => system.replace(AT, `${DIGEST}\n${AT}`);

export const logicWriterN3: Prompt<LogicInput, LogicOutputN3> = {
  ...writer7,
  version: 9,
  system: withDigest(SYSTEM_7),
  schema: logicOutputN3,
};
