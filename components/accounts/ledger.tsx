"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Dialog } from "radix-ui";
import { Calendar, Coins, FileText, Hash } from "lucide-react";
import { Button } from "@/components/buttons";
import { useFormats } from "@/components/formats";
import { CHECK, FOOT, Grid, Head, ROW, TOOLBAR, UNDER_TOOLBAR } from "@/components/table/table";
import { formatDate, formatMoney } from "@/lib/format";
import { editAccount } from "@/app/ws/[ws]/(app)/accounts/actions";
import { KIND_LABELS } from "./money";
import { SpanPicker } from "./span";

type Ledger = {
  account: { id: string; code: string; name: string; kind: string; grp: string; active: boolean; taxRole: string | null };
  opening: number;
  closing: number;
  lines: { journalId: string; number: string; date: string; memo: string; debit: number; credit: number; balance: number }[];
};

// An account's ledger (A2): the balance before the span, every posted line in it with the balance after it, and the
// balance at its end, on the account's own side.
export function LedgerView({ ledger, from, to }: { ledger: Ledger; from: string; to: string }) {
  const fmt = useFormats();
  const money = (n: number) => (n ? formatMoney(n, fmt) : "");
  const a = ledger.account;
  return (
    <div className="flex-1 overflow-auto">
      <div className={TOOLBAR}>
        <span className="flex-1 truncate pl-[35px] text-[15px] text-nav">
          <span className="font-medium text-ink">
            {a.code} · {a.name}
          </span>
          <span className="text-muted">
            {" "}
            · {KIND_LABELS[a.kind]} · {a.grp}
            {a.active ? "" : " · Put away"}
          </span>
        </span>
        <SpanPicker from={from} to={to} />
      </div>
      <div style={UNDER_TOOLBAR}>
      <Grid label={`${a.name} ledger`}>
        <thead>
          <tr>
            <th className={CHECK} />
            <Head icon={Calendar}>Date</Head>
            <Head icon={Hash}>Number</Head>
            <Head icon={FileText}>Memo</Head>
            <Head icon={Coins} right>
              Debit
            </Head>
            <Head icon={Coins} right>
              Credit
            </Head>
            <Head icon={Coins} right>
              Balance
            </Head>
          </tr>
        </thead>
        <tbody>
          <tr className={ROW}>
            <td className={CHECK} />
            <td className="w-32">{formatDate(from, fmt)}</td>
            <td className="w-40" />
            <td className="text-muted">Opening balance</td>
            <td className="w-36" />
            <td className="w-36" />
            <td className="w-40 text-right tabular-nums">{formatMoney(ledger.opening, fmt)}</td>
          </tr>
          {ledger.lines.map((l, i) => (
            <tr key={i} className={ROW}>
              <td className={CHECK} />
              <td>{formatDate(l.date, fmt)}</td>
              <td>
                <Link href={`/accounts/journals/${l.journalId}`} className="text-primary-text hover:underline">
                  {l.number}
                </Link>
              </td>
              <td className="max-w-[420px] truncate">{l.memo}</td>
              <td className="text-right tabular-nums">{money(l.debit)}</td>
              <td className="text-right tabular-nums">{money(l.credit)}</td>
              <td className="text-right tabular-nums">{formatMoney(l.balance, fmt)}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr className={FOOT}>
            <td className={CHECK} />
            <td>{formatDate(to, fmt)}</td>
            <td />
            <td>Closing balance</td>
            <td className="text-right tabular-nums">{money(ledger.lines.reduce((n, l) => n + l.debit, 0))}</td>
            <td className="text-right tabular-nums">{money(ledger.lines.reduce((n, l) => n + l.credit, 0))}</td>
            <td className="text-right font-medium text-ink tabular-nums">{formatMoney(ledger.closing, fmt)}</td>
          </tr>
        </tfoot>
      </Grid>
      </div>
    </div>
  );
}

const INPUT = "h-9 w-full rounded-[6px] border border-line px-2.5 text-[15px] outline-none focus:border-primary focus:ring-3 focus:ring-focus";

// Change an account: its name and heading; or put it away, or use it again (not one Bike posts to on its own). Its
// code and kind never change.
export function AccountActions({ account }: { account: Ledger["account"] }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [v, setV] = useState({ name: account.name, grp: account.grp });
  const [error, setError] = useState<string | null>(null);
  async function save(change: { name?: string; grp?: string; active?: boolean }) {
    const r = await editAccount(account.id, change);
    if (!r.ok) return setError(r.error);
    setError(null);
    setOpen(false);
    router.refresh();
  }
  return (
    <div className="flex items-center gap-2">
      {error && !open ? <span className="max-w-[360px] truncate text-[14.5px] text-[#DC2626]">{error}</span> : null}
      {account.taxRole ? null : (
        <Button small onClick={() => void save({ active: !account.active })}>
          {account.active ? "Put away" : "Use again"}
        </Button>
      )}
      <Dialog.Root open={open} onOpenChange={(o) => (setOpen(o), setError(null), setV({ name: account.name, grp: account.grp }))}>
        <Dialog.Trigger asChild>
          <Button small>Change</Button>
        </Dialog.Trigger>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-40 bg-[rgba(15,23,43,.32)]" />
          <Dialog.Content aria-describedby={undefined} className="fixed top-1/2 left-1/2 z-50 flex w-[440px] -translate-x-1/2 -translate-y-1/2 flex-col gap-3 rounded-[12px] bg-white p-5 shadow-[0_24px_48px_rgba(15,23,43,.2)] outline-none">
            <Dialog.Title className="m-0 text-base font-semibold">
              Change {account.code} · {account.name}
            </Dialog.Title>
            <label className="flex flex-col gap-1 text-[14.5px] text-nav">
              Name
              <input aria-label="Name" value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} className={INPUT} />
            </label>
            <label className="flex flex-col gap-1 text-[14.5px] text-nav">
              Heading
              <input aria-label="Heading" value={v.grp} onChange={(e) => setV({ ...v, grp: e.target.value })} className={INPUT} />
            </label>
            {error ? <div className="text-[15px] text-[#DC2626]">{error}</div> : null}
            <div className="flex justify-end gap-2">
              <Button onClick={() => setOpen(false)}>Cancel</Button>
              <Button kind="primary" onClick={() => void save(v)}>
                Save
              </Button>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </div>
  );
}
