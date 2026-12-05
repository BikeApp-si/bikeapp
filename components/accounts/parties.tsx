"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Dialog } from "radix-ui";
import { Coins, Hash, MapPin, User } from "lucide-react";
import { Button } from "@/components/buttons";
import { Picker } from "@/components/picker";
import { useFormats } from "@/components/formats";
import { CHECK, Grid, Head, ROW, UNDER_TOOLBAR } from "@/components/table/table";
import { formatMoney } from "@/lib/format";
import { GST_STATES, stateName } from "@/lib/india";
import { cn } from "@/lib/utils";
import type { Party } from "@/server/kernel/books/parties";
import { keepParty } from "@/app/ws/[ws]/(app)/accounts/actions";
import { SIDES, type Side } from "./side";

// Customers or suppliers (A3, A4): each with its GSTIN, state and what it owes us or we owe it. A name opens it to
// change, for the books' posters.
export function PartyList({ side, parties, canPost, sections }: { side: Side; parties: Party[]; canPost: boolean; sections?: { id: string; label: string }[] }) {
  const fmt = useFormats();
  const s = SIDES[side];
  const [open, setOpen] = useState<Party | null>(null);
  return (
    <div style={UNDER_TOOLBAR}>
      <Grid label={s.Parties}>
        <thead>
          <tr>
            <th className={CHECK} />
            <Head icon={User}>Name</Head>
            <Head icon={Hash}>GSTIN</Head>
            <Head icon={MapPin}>State</Head>
            <Head icon={Coins} right>
              {s.owed}
            </Head>
          </tr>
        </thead>
        <tbody>
          {parties.map((p) => (
            <tr key={p.id} className={cn(ROW, !p.active && "text-muted")}>
              <td className={CHECK} />
              <td>
                {canPost ? (
                  <button type="button" onClick={() => setOpen(p)} className="cursor-pointer font-medium hover:underline">
                    {p.name}
                  </button>
                ) : (
                  <span className="font-medium">{p.name}</span>
                )}
                {p.active ? null : <span className="ml-2 text-[14px] text-muted">Put away</span>}
              </td>
              <td className="w-48 tabular-nums">{p.gstin}</td>
              <td className="w-56">{stateName(p.state) ?? ""}</td>
              <td className="w-40 text-right tabular-nums">{p.owed ? formatMoney(p.owed, fmt) : ""}</td>
            </tr>
          ))}
        </tbody>
      </Grid>
      {open ? <PartyDialog side={side} party={open} sections={sections} onClose={() => setOpen(null)} /> : null}
    </div>
  );
}

const INPUT = "h-9 w-full rounded-[6px] border border-line px-2.5 text-[15px] outline-none focus:border-primary focus:ring-3 focus:ring-focus";

// Add or change a customer or supplier: its name, GSTIN (which sets its state and PAN), state, address and email; a
// supplier also its PAN and the TDS section its bills are deducted under (A4).
export function PartyDialog({ side, party, sections, onClose }: { side: Side; party: Party | null; sections?: { id: string; label: string }[]; onClose: () => void }) {
  const router = useRouter();
  const s = SIDES[side];
  const [v, setV] = useState({ name: party?.name ?? "", gstin: party?.gstin ?? "", state: party?.state ?? "", address: party?.address ?? "", email: party?.email ?? "", pan: party?.pan ?? "", tdsSection: party?.tdsSection ?? "" });
  const [error, setError] = useState<string | null>(null);
  const field = (k: "name" | "gstin" | "address" | "email" | "pan", label: string) => (
    <label className="flex flex-col gap-1 text-[14.5px] text-nav">
      {label}
      <input aria-label={label} value={v[k]} onChange={(e) => setV({ ...v, [k]: e.target.value })} className={INPUT} />
    </label>
  );
  async function save(active?: boolean) {
    const r = await keepParty(s.party, { ...v, id: party?.id, active });
    if (!r.ok) return setError(r.error);
    onClose();
    router.refresh();
  }
  return (
    <Dialog.Root open onOpenChange={(o) => !o && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-[rgba(15,23,43,.32)]" />
        <Dialog.Content aria-describedby={undefined} className="fixed top-1/2 left-1/2 z-50 flex max-h-[90vh] w-[480px] -translate-x-1/2 -translate-y-1/2 flex-col gap-3 overflow-auto rounded-[12px] bg-white p-5 shadow-[0_24px_48px_rgba(15,23,43,.2)] outline-none">
          <Dialog.Title className="m-0 text-base font-semibold">{party ? party.name : `Add ${s.party}`}</Dialog.Title>
          {field("name", "Name")}
          {field("gstin", "GSTIN")}
          {v.gstin.trim() ? null : (
            <div className="flex flex-col gap-1 text-[14.5px] text-nav">
              State
              <Picker label="State" value={v.state || null} placeholder="Pick a state" options={GST_STATES.map((st) => ({ id: st.code, label: st.name }))} onChange={(state) => setV({ ...v, state: state ?? "" })} />
            </div>
          )}
          {field("address", "Address")}
          {field("email", "Email")}
          {side === "purchases" ? (
            <>
              {field("pan", "PAN")}
              <div className="flex flex-col gap-1 text-[14.5px] text-nav">
                TDS section
                <Picker label="TDS section" value={v.tdsSection || "none"} options={[{ id: "none", label: "No TDS" }, ...(sections ?? [])]} onChange={(t) => setV({ ...v, tdsSection: !t || t === "none" ? "" : t })} />
              </div>
            </>
          ) : null}
          {error ? <div className="text-[15px] text-[#DC2626]">{error}</div> : null}
          <div className="flex justify-end gap-2">
            {party ? (
              <Button kind="ghost" className="mr-auto" onClick={() => void save(!party.active)}>
                {party.active ? "Put away" : "Use again"}
              </Button>
            ) : null}
            <Button onClick={onClose}>Cancel</Button>
            <Button kind="primary" onClick={() => void save()}>
              {party ? "Save" : "Add"}
            </Button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

export function AddParty({ side, sections }: { side: Side; sections?: { id: string; label: string }[] }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button kind="primary" small onClick={() => setOpen(true)}>
        Add {SIDES[side].party}
      </Button>
      {open ? <PartyDialog side={side} party={null} sections={sections} onClose={() => setOpen(false)} /> : null}
    </>
  );
}
