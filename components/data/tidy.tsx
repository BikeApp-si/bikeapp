"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Dialog } from "radix-ui";
import { ChevronRight, Merge } from "lucide-react";
import type { ReactNode } from "react";
import { Button } from "@/components/buttons";
import { mergeTheRows, previewTheMerge } from "@/app/ws/[ws]/(app)/c/[cap]/actions";
import type { DuplicateGroup, GapGroup, MergePreview } from "@/server/kernel/tidy";

// S4's lists: rows that look like the same thing, each pair with Merge (shown first, then done on the click), and rows
// with a required question empty, each opening its row.

const Box = ({ children }: { children: ReactNode }) => <div className="overflow-hidden rounded-[10px] border border-line bg-white">{children}</div>;
const Heading = ({ children }: { children: ReactNode }) => <h2 className="m-0 mt-2.5 px-1 text-[12.5px] font-medium text-muted">{children}</h2>;
const rowClass = (i: number) => `flex min-h-12 items-center gap-3 px-4 py-2 ${i ? "border-t border-line" : ""}`;
const rowHref = (capId: string, sheetId: string, rowId: string) => `/c/${capId}?sheet=${sheetId}&row=${rowId}`;

export function TidyLists({ capId, duplicates, gaps }: { capId: string; duplicates: DuplicateGroup[]; gaps: GapGroup[] }) {
  const [preview, setPreview] = useState<MergePreview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const router = useRouter();

  async function ask(keepId: string, dropId: string) {
    setError(null);
    const r = await previewTheMerge(keepId, dropId);
    if (!r.ok) return setError(r.error);
    setPreview(r.preview);
  }
  async function merge() {
    if (!preview) return;
    setBusy(true);
    const r = await mergeTheRows(preview.keep.id, preview.drop.id);
    setBusy(false);
    if (!r.ok) return setError(r.error);
    setPreview(null);
    router.refresh();
  }

  return (
    <>
      {duplicates.length ? (
      <section aria-label="Duplicates" className="flex flex-col gap-2">
        <Heading>Duplicates</Heading>
          <Box>
            {duplicates.map((g, i) => (
              <div key={`${g.sheetId}:${g.rows.map((r) => r.id).join(",")}`} className={rowClass(i)}>
                <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span className="truncate text-[14.5px] font-medium text-ink">{g.rows.map((r) => r.title).join(" · ")}</span>
                  <span className="text-[13px] text-muted">
                    {g.sheet} · {g.why}
                  </span>
                </span>
                {g.rows.slice(1).map((r) => (
                  <Button key={r.id} onClick={() => void ask(g.rows[0]!.id, r.id)}>
                    <Merge size={14} strokeWidth={1.8} />
                    Merge {r.title}
                  </Button>
                ))}
              </div>
            ))}
          </Box>
      </section>
      ) : null}
      {gaps.length ? (
      <section aria-label="Gaps" className="mt-4 flex flex-col gap-2">
        <Heading>Gaps</Heading>
          <Box>
            {gaps.flatMap((g) => g.rows.map((r) => ({ g, r }))).map(({ g, r }, i) => (
              <Link key={`${g.column}:${r.id}`} href={rowHref(capId, g.sheetId, r.id)} className={`${rowClass(i)} hover:bg-[#F6F8FB]`}>
                <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span className="truncate text-[14.5px] font-medium text-ink">{r.title}</span>
                  <span className="text-[13px] text-muted">
                    {g.sheet} · {g.column} is empty
                  </span>
                </span>
                <ChevronRight size={16} strokeWidth={1.8} className="shrink-0 text-icon" />
              </Link>
            ))}
          </Box>
      </section>
      ) : null}
      {error && !preview ? <p className="m-0 px-1 text-[14.5px] text-[#E7000B]">{error}</p> : null}
      <Dialog.Root open={!!preview} onOpenChange={(o) => !o && setPreview(null)}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 bg-[rgba(15,23,43,.35)]" />
          <Dialog.Content className="fixed top-1/2 left-1/2 w-[520px] -translate-x-1/2 -translate-y-1/2 rounded-[12px] border border-line bg-white p-6 text-[15px] text-ink">
            {preview ? (
              <>
                <Dialog.Title className="m-0 text-[18px] font-semibold">
                  Merge {preview.drop.title} into {preview.keep.title}
                </Dialog.Title>
                <Dialog.Description className="mt-2 mb-0 text-muted">
                  {preview.keep.title} stays; {preview.drop.title} is deleted.
                </Dialog.Description>
                <ul className="mt-3 mb-0 flex list-disc flex-col gap-1 pl-5">
                  {preview.moves.map((m) => (
                    <li key={m.where}>
                      {m.count} {m.count === 1 ? "row" : "rows"} in {m.where} move to {preview.keep.title}
                    </li>
                  ))}
                  {preview.lines ? <li>{preview.lines} {preview.lines === 1 ? "line moves" : "lines move"} to it</li> : null}
                  {preview.fills.map((f) => (
                    <li key={f.column}>
                      {f.column} is filled in: {f.value}
                    </li>
                  ))}
                  {preview.differs.map((d) => (
                    <li key={d.column}>
                      {d.column} stays {d.keep} (not {d.drop})
                    </li>
                  ))}
                </ul>
                {error ? <p className="mt-3 mb-0 text-[#E7000B]">{error}</p> : null}
                <div className="mt-5 flex justify-end gap-2">
                  <Button onClick={() => setPreview(null)}>Cancel</Button>
                  <Button kind="primary" disabled={busy} onClick={() => void merge()}>
                    Merge
                  </Button>
                </div>
              </>
            ) : null}
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </>
  );
}
