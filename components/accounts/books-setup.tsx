"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Picker } from "@/components/picker";
import { COLUMN, LABEL, LAST_ROW, ROW } from "@/components/settings/rows";
import { GST_STATES } from "@/lib/india";
import type { BookSettings, SettingsChange } from "@/server/kernel/books/setup";
import { changeBooksSetup, giveBooks } from "@/app/ws/[ws]/(app)/accounts/actions";
import { JOURNAL_KINDS } from "./money";

const INPUT =
  "h-[34px] w-[280px] rounded-[6px] border border-line px-2.5 text-[15.5px] uppercase shadow-[0_1px_2px_rgba(0,0,0,.04)] outline-none focus:border-primary focus:ring-3 focus:ring-focus";
const ROLES = [
  { id: "accountant", label: "Accountant" },
  { id: "viewer", label: "Viewer" },
  { id: "none", label: "No access" },
];

type Person = { id: string; name: string; title: string | null; role: "admin" | "accountant" | "viewer" | null };

// A text field saved when it's left (Enter leaves it).
function TextRow({ label, value, onSave, last }: { label: string; value: string; onSave: (v: string) => void; last?: boolean }) {
  const [v, setV] = useState(value);
  return (
    <div className={last ? LAST_ROW : ROW}>
      <span className="flex-1 text-base font-medium">{label}</span>
      <input aria-label={label} value={v} onChange={(e) => setV(e.target.value)} onBlur={() => v.trim().toUpperCase() !== value && onSave(v)} onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()} className={INPUT} />
    </div>
  );
}

// Accounts › Setup (A2), admins only: the company's GSTIN, state and TAN, each kind of document's number prefix, and
// who besides the admins may see the books, as an accountant (posts and closes months) or a viewer (reads).
export function BooksSetup({ settings, people }: { settings: BookSettings; people: Person[] }) {
  const router = useRouter();
  const [problem, setProblem] = useState<string | null>(null);
  const done = (r: { ok: boolean; error?: string }) => (r.ok ? (setProblem(null), router.refresh()) : setProblem(r.error ?? null));
  const save = async (change: SettingsChange) => done(await changeBooksSetup(change));
  const kinds = Object.keys(JOURNAL_KINDS);
  return (
    <div className="flex-1 overflow-auto px-8 pt-2 pb-5">
      <div className={COLUMN}>
        {problem ? <div className="pt-3 text-[15px] text-[#DC2626]">{problem}</div> : null}
        <div className={LABEL}>Company</div>
        <TextRow key={`g${settings.gstin}`} label="GSTIN" value={settings.gstin} onSave={(gstin) => save({ gstin })} />
        <div className={ROW}>
          <span className="flex-1 text-base font-medium">State</span>
          <div className="w-[280px]">
            <Picker label="State" value={settings.state || null} placeholder="Pick a state" options={GST_STATES.map((s) => ({ id: s.code, label: s.name }))} onChange={(state) => state && state !== settings.state && void save({ state })} />
          </div>
        </div>
        <TextRow key={`t${settings.tan}`} label="TAN" value={settings.tan} onSave={(tan) => save({ tan })} last />

        <div className={LABEL}>Numbers</div>
        {kinds.map((k, i) => (
          <TextRow key={`${k}${settings.prefixes[k]}`} label={`${JOURNAL_KINDS[k]} prefix`} value={settings.prefixes[k] ?? ""} onSave={(value) => save({ prefix: { kind: k, value } })} last={i === kinds.length - 1} />
        ))}

        <div className={LABEL}>Who sees the books</div>
        {people.map((p, i) => (
          <div key={p.id} className={i === people.length - 1 ? LAST_ROW : ROW}>
            <div className="flex flex-1 flex-col gap-0.5">
              <span className="text-base font-medium">{p.name}</span>
              {p.title ? <span className="text-[15px] text-muted">{p.title}</span> : null}
            </div>
            <div className="w-[280px]">
              {p.role === "admin" ? (
                <span className="px-2.5 text-[15px] text-muted">Admin</span>
              ) : (
                <Picker
                  label={`${p.name}'s access to the books`}
                  value={p.role ?? "none"}
                  options={ROLES}
                  onChange={async (id) => id && id !== (p.role ?? "none") && done(await giveBooks(p.id, id === "none" ? null : (id as "accountant" | "viewer")))}
                />
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
