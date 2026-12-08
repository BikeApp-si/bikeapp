import type { Prompt } from "../prompt.ts";
import { BOOKS } from "./customize-planner@13.ts";
import { CHANGES_TEXT as CHANGES_14, customizePlanner as planner14, SYSTEM as SYSTEM_14, type CustomizeInput } from "./customize-planner@14.ts";
import type { CustomizeOutput } from "./customize-planner@12.ts";

// Version 16 (N3, Dec 6): a rule turned off and on again (rule_on_off), rules that repeat every day at an hour and
// send one digest email, and what Bike already does with a row that waits on someone, so the planner stops refusing
// "stop asking once it's won" or "send me one list each morning instead of an email per deal". Version 17 is the same
// for a company whose books are started.

const N3 = `- rule_on_off (rule_on_off: the rule's sentence as it reads now, and on true or false): a rule turned off, kept as it is, or on again ("pause the renewal reminders", "turn the follow-up emails back on"). Nothing else about it changes.
- A rule may repeat every day at an hour ("every morning at 7") and send a digest: one email to the people it names, listing the rows its condition holds for today, each person only the rows they may see, with no email on a day with none. "Send me one list each morning instead of an email per deal" is a rule change for the digest, and rule_on_off for the rule that emails per row.
- A row that waits on someone (an ask_person rule) stops waiting by itself once the question it waits for is filled in or changed, once it moves on from the step it waits at, and once it reaches an end step (Won, Lost, Done). "Stop asking once a deal is won" needs no change, since Bike already does it: answer type "clarify", saying so in plain words, with choices that change something more (a rule turned off, a reminder that stops at another step).`;

const AT = "\nWhen a question becomes shown only sometimes";
if (!CHANGES_14.includes(AT)) throw new Error("customize-planner@16: version 14's text changed.");
const CHANGES_TEXT = CHANGES_14.replace(AT, `\n${N3}${AT}`);
export const SYSTEM = SYSTEM_14.replace(CHANGES_14, CHANGES_TEXT);
if (SYSTEM === SYSTEM_14) throw new Error("customize-planner@16: version 14's text changed.");

export const customizePlannerN3: Prompt<CustomizeInput, CustomizeOutput> = { ...planner14, version: 16, system: SYSTEM };
export const customizePlannerBooksN3: Prompt<CustomizeInput, CustomizeOutput> = {
  ...planner14,
  version: 17,
  system: SYSTEM.replace("How you decide:", `${BOOKS}\n\nHow you decide:`),
};
