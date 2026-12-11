import type { Prompt } from "../prompt.ts";
import { logicWriterN3, type LogicOutputN3 } from "./logic-writer@9.ts";
import { logicWriterBooksN3, type LogicBooksOutputN3 } from "./logic-writer@10.ts";
import type { LogicInput } from "./logic-writer@7.ts";
import type { LogicBooksInput } from "./logic-writer@8.ts";

// Version 11 (Dec 11), for Customize: a rule may change the row that ran it ("when a deal's Stage changes, set its
// Stage date to today"): update_row_in into its own sheet with via null. Before, a rule could only change a row a
// link pointed to, so a value kept on the row itself (a date stamped when something happens, a flag, a count) was
// never kept by a rule, in any app. Version 12 is the same for a company whose books are started. Earlier versions
// stay as recorded.

const BLOCK = "update_row_in (update the row a link column points to; setting its step column moves it)";
const BLOCK_NOW = "update_row_in (update the row a link column points to, or the row that ran the rule itself; setting its step column moves it)";
const HOW = "  - update_row_in names the link column (via) on this sheet that points at the row to update; its map sets that row's columns (setting its step column moves it).";
export const OWN_ROW = `${HOW}
  - To change the row that ran the rule itself, update_row_in has target the rule's own capability and sheet and via null; its map sets that row's own columns ("when a deal's Stage changes, set its Stage date to today": trigger field_changed on the step column Stage, map Stage date to {"ref":"today"}). A rule on a step column's change runs whenever a row moves; "when it moves to Won" is enters_step. Never map the column the rule watches, so a rule doesn't set itself off.`;

export function withOwnRow(system: string): string {
  if (!system.includes(BLOCK) || !system.includes(HOW)) throw new Error("logic-writer@11: the text it builds on changed.");
  return system.replace(BLOCK, BLOCK_NOW).replace(HOW, OWN_ROW);
}

export const logicWriterOwnRow: Prompt<LogicInput, LogicOutputN3> = { ...logicWriterN3, version: 11, system: withOwnRow(logicWriterN3.system) };
export const logicWriterBooksOwnRow: Prompt<LogicBooksInput, LogicBooksOutputN3> = { ...logicWriterBooksN3, version: 12, system: withOwnRow(logicWriterBooksN3.system) };
