import type { Prompt } from "../prompt.ts";
import type { CustomizeInput } from "./customize-planner@14.ts";
import type { CustomizeOutput } from "./customize-planner@12.ts";
import { customizePlannerBooksN3, customizePlannerN3 } from "./customize-planner@16.ts";

// Version 18 (Dec 11): a rule may change the row that ran it (logic-writer@11), so the planner no longer refuses
// "when a deal moves, set its Stage date to today", or a value kept on the row whenever something happens to it.
// Version 19 is the same for a company whose books are started.

const AT = "Changing when a reminder comes (\"90 days instead of 60\") replaces that rule.";
const OWN_ROW = `${AT} A rule may also set a value on the row that ran it, whenever something happens to that row ("when a deal's Stage changes, set its Stage date to today", "when a ticket is reopened, add 1 to Times reopened"): a rule change, on a column that is there or one added in the same reply.`;

function withOwnRow(system: string): string {
  if (!system.includes(AT)) throw new Error("customize-planner@18: the text it builds on changed.");
  return system.replace(AT, OWN_ROW);
}

export const customizePlannerOwnRow: Prompt<CustomizeInput, CustomizeOutput> = { ...customizePlannerN3, version: 18, system: withOwnRow(customizePlannerN3.system) };
export const customizePlannerBooksOwnRow: Prompt<CustomizeInput, CustomizeOutput> = { ...customizePlannerBooksN3, version: 19, system: withOwnRow(customizePlannerBooksN3.system) };
