"use client";

import { useEffect, useState } from "react";
import { Dialog } from "radix-ui";
import { Button } from "@/components/buttons";
import { Picker } from "@/components/picker";
import { addForEachApply, addForEachPreview, addForEachTargets } from "@/app/ws/[ws]/(app)/c/[cap]/actions";
import type { ForEachColumn } from "@/server/kernel/for-each";
import { FieldInput } from "./field-input";
import { columnIcon, QuestionRow } from "./question-row";
import type { Person, SheetView } from "./types";

// Add one for every row of … (0.7, S2): the rows picked in the table, a sheet to add to, how each new row is filled in
// (the row itself, a question copied from it, or one answer asked here for all), then what would be added and each one
// that can't be, with why. Nothing is added until Add; then all of them, or none.

type Target = { capId: string; capName: string; sheetId: string; sheetName: string; links: boolean };
type Preview = { sheet: string; row: { one: string; many: string }; columns: ForEachColumn[]; rows: { id: string; title: string; problem: string | null }[] };

export function ForEachDialog({ sheet, ids, people, onClose, onAdded }: { sheet: SheetView; ids: string[]; people: Person[]; onClose: () => void; onAdded: (count: number, what: string) => void }) {
  const [targets, setTargets] = useState<Target[] | null>(null);
  const [target, setTarget] = useState<Target | null>(null);
  const [values, setValues] = useState<Record<string, unknown>>({});
  const [preview, setPreview] = useState<Preview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void addForEachTargets(ids).then((r) => {
      if (!r.ok) return setError(r.error);
      setTargets(r.targets);
      setTarget(r.targets.find((t) => t.links) ?? null);
    });
  }, [ids]);

  useEffect(() => {
    if (!target) return;
    const t = setTimeout(async () => {
      const r = await addForEachPreview({ rowIds: ids, capId: target.capId, sheetId: target.sheetId, values });
      if (!r.ok) return setError(r.error);
      setError(null);
      setPreview(r.preview);
    }, 250);
    return () => clearTimeout(t);
  }, [ids, target, values]);

  async function add() {
    if (!target || !preview) return;
    setBusy(true);
    const r = await addForEachApply({ rowIds: ids, capId: target.capId, sheetId: target.sheetId, values });
    setBusy(false);
    if (!r.ok) return setError(r.error);
    onAdded(r.ids.length, r.ids.length === 1 ? preview.row.one : preview.row.many);
  }

  const picked = `${ids.length} ${ids.length === 1 ? sheet.row.one : sheet.row.many}`;
  const refused = preview?.rows.filter((r) => r.problem) ?? [];
  const words = preview ? (preview.rows.length === 1 ? preview.row.one : preview.row.many) : "";
  const fieldCtx = { capId: target?.capId ?? "", people, names: { people: {}, rows: {}, files: {} }, steps: [], onFileName: () => {} };

  return (
    <Dialog.Root open onOpenChange={(o) => !o && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-[rgba(15,23,43,.32)]" />
        <Dialog.Content aria-describedby={undefined} className="fixed top-1/2 left-1/2 z-50 flex max-h-[85vh] w-[520px] -translate-x-1/2 -translate-y-1/2 flex-col gap-3.5 overflow-auto rounded-[12px] bg-white p-5 shadow-[0_24px_48px_rgba(15,23,43,.2)] outline-none">
          <Dialog.Title className="m-0 text-base font-semibold">Add one for each of {picked}</Dialog.Title>
          <div className="flex flex-col">
            <QuestionRow icon={columnIcon({ type: "link" })} label="Add to">
              {targets ? (
                <Picker
                  label="Add to"
                  value={target ? `${target.capId}:${target.sheetId}` : null}
                  placeholder="Pick a sheet"
                  onChange={(id) => {
                    setTarget(targets.find((t) => `${t.capId}:${t.sheetId}` === id) ?? null);
                    setValues({});
                    setPreview(null);
                  }}
                  options={targets.map((t) => ({ id: `${t.capId}:${t.sheetId}`, label: `${t.sheetName} · ${t.capName}` }))}
                />
              ) : (
                <span className="text-muted">…</span>
              )}
            </QuestionRow>
            {preview?.columns.map((c) => (
              <QuestionRow key={c.id} icon={columnIcon(c.column ?? { type: c.how === "row" ? "link" : "text" })} label={c.name} right={c.how === "asked" && c.column?.required ? "Required" : undefined}>
                {c.how === "row" ? (
                  <span className="text-muted">The {sheet.row.one} itself</span>
                ) : c.how === "copied" ? (
                  <span className="text-muted">Copied from {c.from}</span>
                ) : (
                  <FieldInput flat dropdown column={c.column!} value={values[c.id]} ctx={fieldCtx} onChange={(v) => setValues((old) => ({ ...old, [c.id]: v }))} onError={() => {}} />
                )}
              </QuestionRow>
            ))}
          </div>
          {preview ? (
            refused.length ? (
              <div className="rounded-[8px] border border-line px-3 py-1 text-[15px]" aria-label="Can't be added">
                {refused.slice(0, 5).map((r, i) => (
                  <div key={r.id} className={i < Math.min(refused.length, 5) - 1 ? "flex gap-3 border-b border-fill py-1.5" : "flex gap-3 py-1.5"}>
                    <span className="shrink-0 font-medium">{r.title}</span>
                    <span className="text-[#DC2626]">{r.problem}</span>
                  </div>
                ))}
                {refused.length > 5 ? <div className="py-1.5 text-muted">and {refused.length - 5} more</div> : null}
              </div>
            ) : (
              <div className="text-[15px] text-nav">
                {preview.rows.length} {words} to add to {preview.sheet}, one for each {sheet.row.one}. Recorded in the Audit log.
              </div>
            )
          ) : null}
          {error ? <div className="text-[15px] text-[#DC2626]">{error}</div> : null}
          <div className="flex justify-end gap-2">
            <Button onClick={onClose}>Cancel</Button>
            <Button kind="primary" disabled={!preview || !!refused.length || busy} onClick={() => void add()}>
              {preview ? `Add ${preview.rows.length} ${words}` : "Add"}
            </Button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
