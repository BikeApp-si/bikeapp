import type { Prompt } from "../prompt.ts";
import { CHANGES_TEXT as CHANGES_12, customizePlanner as planner12, SYSTEM as SYSTEM_12, type CustomizeInput as Input12, type CustomizeOutput } from "./customize-planner@12.ts";

// Version 14 (N1, Dec 6): changes that never break rows. Choices added and removed, a question made optional or
// required, kept unique, and on a sheet with no rows anything: a question or step removed, a question's type changed;
// a choice made plain text on any sheet. The planner is told which sheets have no rows (a yes or no, never a value),
// so it plans these instead of refusing, and it never says rows exist when they don't. Recording an admin's own AI on
// Dec 6, version 12 refused four such changes on an empty app, saying each "would change rows you already have".

export type CustomizeInput = Input12 & {
  // This app's sheets that have no rows yet, by name, sorted; the kernel checks again before anything is applied.
  empty_sheets: string[];
};

const N1 = `- add_choices (sheet, choices: column and names): choices added to a choice question ("add Personal to Leave type"). Always fine: rows keep their choices.
- remove_choices (sheet, choices: column and names): choices taken off a choice question. Bike refuses it while a row has one of them, and says how many; renaming the choice is the nearest.
- set_required (sheet, required: column and true or false): a question made optional (always fine), or required (Bike refuses it while a row has it empty, and says how many).
- set_unique (sheet, unique: column and true or false): a text, email or phone question kept unique ("CRM id is unique"): Bike refuses a second row with the same value, from anyone, a rule or an import. Bike refuses turning it on while two rows share a value.
- remove (sheet, remove: what "column" or "step", and its name): a question or a step taken off a sheet with no rows; on a sheet with rows, only a step no row is at. Never the question that names each row, the step question or the first step.
- set_type (sheet, retype: column, type, and options: the choices when it becomes a choice, else null): a question's type changed on a sheet with no rows. On a sheet with rows, only a choice made "text": each row's choice is written as its name, the choices are kept beside it, read only, and Bike shows the rows before Apply.
- A lowest or highest number ("a score from 1 to 10") is add_sheet_check with that condition.`;

const NOTHING_ELSE_12 = "Nothing else may move data: no removing a sheet, column, step, role or rule, no changing a column's type other than link_column.";
const NOTHING_ELSE = `Which sheets have no rows yet is in the context (empty_sheets). On one of them, nothing can move, so remove and set_type are fine there. On a sheet with rows, nothing else may move data: no removing a column, a step rows are at, a sheet, a role or a rule, no changing a column's type other than link_column and a choice made text. Never say a change would touch rows a sheet doesn't have.`;

if (!CHANGES_12.includes(NOTHING_ELSE_12)) throw new Error("customize-planner@14: version 12's text changed.");
export const CHANGES_TEXT = CHANGES_12.replace(NOTHING_ELSE_12, NOTHING_ELSE).replace(
  "\nWhen a question becomes shown only sometimes",
  `\n${N1}\nWhen a question becomes shown only sometimes`,
);
if (CHANGES_TEXT === CHANGES_12 || !CHANGES_TEXT.includes(N1)) throw new Error("customize-planner@14: version 12's text changed.");

export const SYSTEM = SYSTEM_12.replace(CHANGES_12, CHANGES_TEXT);

export const customizePlanner: Prompt<CustomizeInput, CustomizeOutput> = {
  ...(planner12 as unknown as Prompt<CustomizeInput, CustomizeOutput>),
  version: 14,
  system: SYSTEM,
  render(i) {
    const out = planner12.render(i);
    // The context's last field, so everything before it reads as version 12's.
    const context = JSON.stringify({ ...JSON.parse(out.context), empty_sheets: i.empty_sheets }, null, 1);
    return { ...out, context };
  },
};
