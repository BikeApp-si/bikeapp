// What a chat keeps for its work (Bike 1's server/chat/types.ts, the plan and import parts): a plan as stored in the
// chat (plans.draft), and a file waiting to be imported with it. Customize and company rules keep their own drafts.
import type { DesignOutput } from "../ai/prompts/capability-designer@11.ts";
import type { DraftRule } from "../kernel/plans/draft.ts";
import type { CheckedFile } from "../kernel/plans/import-check.ts";

// What the designer and logic writer wrote, the new app's id (kept across versions), and what the kernel worked out
// for it. The files are compiled again from this on Create, so what is applied is checked against the company as it
// is then.
export type PlanDraft = {
  newId: string;
  design: DesignOutput;
  rules: DraftRule[];
  couldNot: { sentence: string; reason: string }[];
  summary: string; // "1 sheet, 5 steps, 2 rules, 2 roles"
  preview: string; // the 90-day line (5j)
  import?: ImportDraft | null; // a file to import on Create (5g)
};

// A CSV waiting to be imported when the app is created, as the kernel checked it (5g).
export type ImportDraft = CheckedFile;
