import type { Prompt } from "../prompt.ts";
import { customizePlanner, SYSTEM as SYSTEM_12, type CustomizeInput, type CustomizeOutput } from "./customize-planner@12.ts";

// Version 13 (0.7, A6): for a company whose books are started, the planner knows invoices and bills live in Bike's
// built-in Accounts, so "raise a draft bill when a purchase is received" is a rule (for the logic writer's version 8),
// not a new Bills sheet; recording A6 with version 12, it asked which Bills sheet to add. A company without books
// keeps version 12, so its requests stay as recorded.

export const BOOKS = `This company keeps its books in Bike's Accounts, which is built in and isn't an app: its invoices (to customers) and bills (from suppliers) live there. When the admin asks for an invoice or a bill to be raised from this app's rows ("when a purchase is received, raise a draft bill from its supplier"), that is a rule change: one sentence for the logic writer, keeping the account, the GST rate and the amount as the admin says them. Never add a sheet, a step or a column for invoices or bills, and never ask where they should be kept. A rule only raises a draft; a person in Accounts checks and posts it.`;

export const customizePlannerBooks: Prompt<CustomizeInput, CustomizeOutput> = {
  ...customizePlanner,
  version: 13,
  system: SYSTEM_12.replace("How you decide:", `${BOOKS}\n\nHow you decide:`),
};
