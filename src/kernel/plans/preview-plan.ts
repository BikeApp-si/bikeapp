// What a plan's rules would have done on the last 90 days (5j), worked out by the kernel, never the AI (Bike 1's
// plans/preview-plan.ts). Only rules that trigger on sheets that already exist can be replayed: the ones Also changes
// add to existing apps. The new app has no rows yet.
import type { Call } from "../call.ts";
import { KernelError } from "../company.ts";
import { previewOn } from "../preview.ts";
import type { CheckedPlan } from "./plan.ts";

export async function previewPlan(call: Call, plan: CheckedPlan): Promise<string> {
  if (!call.setup.people.get(call.ctx.person)?.admin) throw new KernelError("Only admins can do that.");
  const lines: string[] = [];
  for (const [capId, e] of plan.edited) {
    const added = e.after.rules.filter((r) => !e.before.rules.some((b) => b.id === r.id));
    for (const rule of added) {
      try {
        lines.push((await previewOn(call, capId, rule)).summary);
      } catch (err) {
        // A rule that reads what the plan adds can't be replayed on the file as it is today.
        if (!(err instanceof KernelError)) throw err;
      }
    }
  }
  const tail = "Nothing changes until you click Create.";
  return lines.length ? `${lines.join(" ")} ${tail}` : `${plan.file.name} has no rows yet, so there’s nothing to replay. ${tail}`;
}
