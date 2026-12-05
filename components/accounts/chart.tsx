"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Dialog } from "radix-ui";
import { Hash, Type, Tag, Coins, FolderTree } from "lucide-react";
import { Button } from "@/components/buttons";
import { Picker } from "@/components/picker";
import { useFormats } from "@/components/formats";
import { CHECK, Grid, Head, NO_TOOLBAR, ROW } from "@/components/table/table";
import { formatMoney } from "@/lib/format";
import { cn } from "@/lib/utils";
import { newAccount } from "@/app/ws/[ws]/(app)/accounts/actions";
import { KIND_LABELS } from "./money";

export type ChartRow = { id: string; code: string; name: string; kind: string; grp: string; active: boolean; balance: number };

// The chart of accounts (A2): every account by code, its heading, its kind and its balance today on its own side.
// An account put away stays listed, muted, so old entries still read.
export function Chart({ accounts }: { accounts: ChartRow[] }) {
  const fmt = useFormats();
  return (
    <div className={cn("flex-1 overflow-auto", NO_TOOLBAR)}>
      <Grid label="Chart of accounts">
        <thead>
          <tr>
            <th className={CHECK} />
            <Head icon={Hash}>Code</Head>
            <Head icon={Type}>Name</Head>
            <Head icon={FolderTree}>Heading</Head>
            <Head icon={Tag}>Kind</Head>
            <Head icon={Coins} right>
              Balance
            </Head>
          </tr>
        </thead>
        <tbody>
          {accounts.map((a) => (
            <tr key={a.id} className={cn(ROW, !a.active && "text-muted")}>
              <td className={CHECK} />
              <td className="w-24 tabular-nums">{a.code}</td>
              <td>
                <Link href={`/accounts/a/${a.id}`} className="font-medium hover:underline">
                  {a.name}
                </Link>
                {a.active ? null : <span className="ml-2 text-[14px] text-muted">Put away</span>}
              </td>
              <td className="text-nav">{a.grp}</td>
              <td className="w-28">{KIND_LABELS[a.kind]}</td>
              <td className="w-40 text-right tabular-nums">{a.balance ? formatMoney(a.balance, fmt) : ""}</td>
            </tr>
          ))}
        </tbody>
      </Grid>
    </div>
  );
}

const INPUT = "h-9 w-full rounded-[6px] border border-line px-2.5 text-[15px] outline-none focus:border-primary focus:ring-3 focus:ring-focus";

// Add account: a code, a name, its kind and its heading (the headings already used are offered).
export function AddAccount({ headings }: { headings: string[] }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [v, setV] = useState({ code: "", name: "", kind: "expense", grp: "" });
  const [error, setError] = useState<string | null>(null);
  const set = (k: keyof typeof v) => (e: React.ChangeEvent<HTMLInputElement>) => setV({ ...v, [k]: e.target.value });
  async function add() {
    const r = await newAccount(v);
    if (!r.ok) return setError(r.error);
    setOpen(false);
    setV({ code: "", name: "", kind: "expense", grp: "" });
    router.push(`/accounts/a/${r.id}`);
  }
  return (
    <Dialog.Root open={open} onOpenChange={(o) => (setOpen(o), setError(null))}>
      <Dialog.Trigger asChild>
        <Button kind="primary">Add account</Button>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-[rgba(15,23,43,.32)]" />
        <Dialog.Content aria-describedby={undefined} className="fixed top-1/2 left-1/2 z-50 flex w-[440px] -translate-x-1/2 -translate-y-1/2 flex-col gap-3 rounded-[12px] bg-white p-5 shadow-[0_24px_48px_rgba(15,23,43,.2)] outline-none">
          <Dialog.Title className="m-0 text-base font-semibold">Add account</Dialog.Title>
          <label className="flex flex-col gap-1 text-[14.5px] text-nav">
            Code
            <input aria-label="Code" value={v.code} onChange={set("code")} className={INPUT} />
          </label>
          <label className="flex flex-col gap-1 text-[14.5px] text-nav">
            Name
            <input aria-label="Name" value={v.name} onChange={set("name")} className={INPUT} />
          </label>
          <div className="flex flex-col gap-1 text-[14.5px] text-nav">
            Kind
            <Picker label="Kind" value={v.kind} onChange={(k) => k && setV({ ...v, kind: k })} options={Object.entries(KIND_LABELS).map(([id, label]) => ({ id, label }))} />
          </div>
          <label className="flex flex-col gap-1 text-[14.5px] text-nav">
            Heading
            <input aria-label="Heading" list="book-headings" value={v.grp} onChange={set("grp")} className={INPUT} />
            <datalist id="book-headings">
              {headings.map((h) => (
                <option key={h} value={h} />
              ))}
            </datalist>
          </label>
          {error ? <div className="text-[15px] text-[#DC2626]">{error}</div> : null}
          <div className="flex justify-end gap-2">
            <Button onClick={() => setOpen(false)}>Cancel</Button>
            <Button kind="primary" onClick={() => void add()}>
              Add
            </Button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
