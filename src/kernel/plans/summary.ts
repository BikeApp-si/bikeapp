import type { CapabilityFile } from "../../appfile/file.ts";

// An app in a few words (Bike 1's capabilities.ts summary): "1 sheet, 5 steps, 2 rules, 2 roles"; end steps count as one.
export function summary(file: CapabilityFile): string {
  const steps = file.sheets.reduce((n, s) => {
    const flow = s.steps ?? [];
    return n + flow.filter((st) => !st.end).length + (flow.some((st) => st.end) ? 1 : 0);
  }, 0);
  const n = (count: number, word: string) => `${count} ${word}${count === 1 ? "" : "s"}`;
  return [n(file.sheets.length, "sheet"), n(steps, "step"), n(file.rules.length, "rule"), n(file.roles.length, "role")].join(", ");
}
