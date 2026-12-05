import { notFound } from "next/navigation";
import { connection } from "next/server";
import { CapIcon } from "@/components/cap-icon";
import { TopBar } from "@/components/shell/top-bar";
import { TidyLists } from "@/components/data/tidy";
import { capColor } from "@/lib/cap-colors";
import { asPage } from "@/server/auth/kernel-call";
import { currentWorkspace, requirePerson } from "@/server/auth/current";
import { AccessError } from "@/server/kernel/context";
import { findDuplicates, findGaps } from "@/server/kernel/tidy";
import { capabilityView } from "@/server/kernel/views";

// Duplicates and gaps (0.7, S4), from an app's ⋯ menu, admins only: what the kernel found, and Merge.
export default async function TidyPage({ params }: { params: Promise<{ ws: string; cap: string }> }) {
  await connection();
  const { ws: wsParam, cap: capId } = await params;
  const ws = await currentWorkspace(wsParam);
  const person = await requirePerson(ws);
  if (!person.isAdmin) notFound();
  const data = await asPage(wsParam, async (tx, ctx) => {
    const view = await capabilityView(tx, ctx, capId).catch((e) => (e instanceof AccessError ? null : Promise.reject(e)));
    if (!view) return null;
    return { view, duplicates: await findDuplicates(tx, ctx, capId), gaps: await findGaps(tx, ctx, capId) };
  });
  if (!data) notFound();
  const { view, duplicates, gaps } = data;
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <TopBar title={`${view.name} · Duplicates and gaps`} icon={<CapIcon name={view.icon} size={16} strokeWidth={1.8} color={capColor(view.color)} />} />
      <div className="flex min-h-0 flex-1 flex-col overflow-auto">
        <div className="mx-auto flex w-full max-w-[820px] flex-col gap-2 px-6 pt-6 pb-10">
          <TidyLists capId={capId} duplicates={duplicates} gaps={gaps} />
        </div>
      </div>
    </div>
  );
}
