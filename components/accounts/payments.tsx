"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Dialog } from "radix-ui";
import { Calendar, CircleDot, Coins, Hash, Landmark, Link2, User } from "lucide-react";
import { Button } from "@/components/buttons";
import { Picker } from "@/components/picker";
import { useFormats } from "@/components/formats";
import { CHECK, Grid, Head, ROW, UNDER_TOOLBAR } from "@/components/table/table";
import { formatDate, formatMoney } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { PaymentView } from "@/server/kernel/books/payments";
import { recordPay, reversePay } from "@/app/ws/[ws]/(app)/accounts/actions";
import { amountText, parseAmount } from "./money";
import { SIDES, type Side } from "./side";

export type OpenDoc = { id: string; number: string; partyId: string; date: string; open: number };
type Choice = { id: string; label: string };

// Receipts or payments (A3, A4), newest first: what each brought, the TDS deducted, and what it settled.
export function PaymentList({ side, payments, canPost }: { side: Side; payments: PaymentView[]; canPost: boolean }) {
  const fmt = useFormats();
  const router = useRouter();
  const s = SIDES[side];
  const [error, setError] = useState<string | null>(null);
  return (
    <div style={UNDER_TOOLBAR}>
      {error ? <div className="px-10 py-2 text-[15px] text-[#DC2626]">{error}</div> : null}
      <Grid label={s.Pays}>
        <thead>
          <tr>
            <th className={CHECK} />
            <Head icon={Calendar}>Date</Head>
            <Head icon={Hash}>Number</Head>
            <Head icon={User}>{s.Party}</Head>
            <Head icon={Landmark}>Account</Head>
            <Head icon={Coins} right>
              Amount
            </Head>
            {side === "sales" ? (
              <Head icon={Coins} right>
                TDS
              </Head>
            ) : null}
            <Head icon={Link2}>Settles</Head>
            <Head icon={CircleDot}>Status</Head>
          </tr>
        </thead>
        <tbody>
          {payments.map((p) => (
            <tr key={p.id} className={cn(ROW, p.reversed && "text-muted")}>
              <td className={CHECK} />
              <td className="w-32">{formatDate(p.date, fmt)}</td>
              <td className="w-40 font-medium">{p.number}</td>
              <td>{p.partyName}</td>
              <td className="w-40">{p.accountName}</td>
              <td className="w-36 text-right tabular-nums">{formatMoney(p.amount, fmt)}</td>
              {side === "sales" ? <td className="w-28 text-right tabular-nums">{p.tds ? formatMoney(p.tds, fmt) : ""}</td> : null}
              <td className="max-w-[260px] truncate">{p.settled.map((x) => x.number).join(", ")}</td>
              <td className="w-36">
                {p.reversed ? (
                  "Reversed"
                ) : canPost ? (
                  <Button
                    small
                    kind="ghost"
                    onClick={async () => {
                      const r = await reversePay(p.id);
                      if (!r.ok) return setError(r.error);
                      setError(null);
                      router.refresh();
                    }}
                  >
                    Reverse {p.number.split("/").pop()}
                  </Button>
                ) : (
                  "Posted"
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </Grid>
    </div>
  );
}

const INPUT = "h-9 w-full rounded-[6px] border border-line px-2.5 text-[15px] outline-none focus:border-primary focus:ring-3 focus:ring-focus";

// Record a receipt or payment: who, when, into or out of which account, how much (and for a receipt, the TDS the
// customer deducted), and what it settles; the oldest open ones are filled in first, and each can be changed.
export function PaymentDialog({ side, parties, accounts, openDocs, today, partyId, onClose }: { side: Side; parties: Choice[]; accounts: Choice[]; openDocs: OpenDoc[]; today: string; partyId?: string; onClose: () => void }) {
  const router = useRouter();
  const fmt = useFormats();
  const s = SIDES[side];
  const [party, setParty] = useState<string | null>(partyId ?? null);
  const [date, setDate] = useState(today);
  const [account, setAccount] = useState<string | null>(accounts[0]?.id ?? null);
  const [amount, setAmount] = useState("");
  const [tds, setTds] = useState("");
  const [memo, setMemo] = useState("");
  const [settle, setSettle] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const docs = openDocs.filter((d) => d.partyId === party).sort((a, b) => a.date.localeCompare(b.date));

  // The oldest open ones first, up to what this brings.
  function fill(total: number, forParty = party) {
    let left = total;
    const next: Record<string, string> = {};
    for (const d of openDocs.filter((x) => x.partyId === forParty).sort((a, b) => a.date.localeCompare(b.date))) {
      const take = Math.min(left, d.open);
      next[d.id] = amountText(take);
      left -= take;
    }
    setSettle(next);
  }
  const brings = (parseAmount(amount) ?? 0) + (parseAmount(tds) ?? 0);

  async function save() {
    const a = parseAmount(amount);
    const t = parseAmount(tds);
    if (a === null || t === null || Object.values(settle).some((x) => parseAmount(x) === null)) return setError("An amount is a number, such as 1500 or 1500.50.");
    const r = await recordPay({
      kind: s.pay,
      partyId: party ?? "",
      date,
      accountId: account ?? "",
      amount: a,
      tds: t,
      memo,
      allocations: docs.map((d) => ({ documentId: d.id, amount: parseAmount(settle[d.id] ?? "") ?? 0 })).filter((x) => x.amount),
    });
    if (!r.ok) return setError(r.error);
    onClose();
    router.push(`${s.base}/payments`);
    router.refresh();
  }

  return (
    <Dialog.Root open onOpenChange={(o) => !o && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-[rgba(15,23,43,.32)]" />
        <Dialog.Content aria-describedby={undefined} className="fixed top-1/2 left-1/2 z-50 flex max-h-[90vh] w-[520px] -translate-x-1/2 -translate-y-1/2 flex-col gap-3 overflow-auto rounded-[12px] bg-white p-5 shadow-[0_24px_48px_rgba(15,23,43,.2)] outline-none">
          <Dialog.Title className="m-0 text-base font-semibold">{s.record}</Dialog.Title>
          <div className="flex flex-col gap-1 text-[14.5px] text-nav">
            {s.Party}
            <Picker label={s.Party} value={party} placeholder={`Pick a ${s.party}`} options={parties} onChange={(p) => (setParty(p), fill(brings, p))} />
          </div>
          <div className="flex gap-3">
            <label className="flex flex-1 flex-col gap-1 text-[14.5px] text-nav">
              Date
              <input type="date" aria-label="Date" value={date} onChange={(e) => setDate(e.target.value)} className={INPUT} />
            </label>
            <div className="flex flex-1 flex-col gap-1 text-[14.5px] text-nav">
              {side === "sales" ? "Into" : "From"}
              <Picker label={side === "sales" ? "Into" : "From"} value={account} options={accounts} onChange={setAccount} />
            </div>
          </div>
          <div className="flex gap-3">
            <label className="flex flex-1 flex-col gap-1 text-[14.5px] text-nav">
              Amount
              <input aria-label="Amount" inputMode="decimal" value={amount} onChange={(e) => (setAmount(e.target.value), fill((parseAmount(e.target.value) ?? 0) + (parseAmount(tds) ?? 0)))} className={cn(INPUT, "text-right tabular-nums")} />
            </label>
            {side === "sales" ? (
              <label className="flex flex-1 flex-col gap-1 text-[14.5px] text-nav">
                TDS deducted
                <input aria-label="TDS deducted" inputMode="decimal" value={tds} onChange={(e) => (setTds(e.target.value), fill((parseAmount(amount) ?? 0) + (parseAmount(e.target.value) ?? 0)))} className={cn(INPUT, "text-right tabular-nums")} />
              </label>
            ) : null}
          </div>
          <label className="flex flex-col gap-1 text-[14.5px] text-nav">
            Memo
            <input aria-label="Memo" value={memo} onChange={(e) => setMemo(e.target.value)} className={INPUT} />
          </label>
          {docs.length ? (
            <div className="rounded-[8px] border border-line px-3 py-1" aria-label="Settles">
              {docs.map((d, i) => (
                <div key={d.id} className={cn("flex items-center gap-3 py-1.5 text-[15px]", i < docs.length - 1 && "border-b border-fill")}>
                  <span className="w-36 font-medium">{d.number}</span>
                  <span className="flex-1 text-muted">{formatMoney(d.open, fmt)} open</span>
                  <input aria-label={`Settle ${d.number}`} inputMode="decimal" value={settle[d.id] ?? ""} onChange={(e) => setSettle({ ...settle, [d.id]: e.target.value })} className={cn(INPUT, "h-8 w-32 text-right tabular-nums")} />
                </div>
              ))}
            </div>
          ) : null}
          {error ? <div className="text-[15px] text-[#DC2626]">{error}</div> : null}
          <div className="flex justify-end gap-2">
            <Button onClick={onClose}>Cancel</Button>
            <Button kind="primary" onClick={() => void save()}>
              Record
            </Button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

export function RecordPayment(props: Omit<Parameters<typeof PaymentDialog>[0], "onClose"> & { label?: string; primary?: boolean }) {
  const [open, setOpen] = useState(false);
  const { label, primary = true, ...rest } = props;
  return (
    <>
      <Button kind={primary ? "primary" : "outline"} small onClick={() => setOpen(true)}>
        {label ?? SIDES[props.side].record}
      </Button>
      {open ? <PaymentDialog {...rest} onClose={() => setOpen(false)} /> : null}
    </>
  );
}
