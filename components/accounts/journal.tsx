"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Dialog } from "radix-ui";
import { Coins, FileText, Landmark, Trash2 } from "lucide-react";
import { Button, IconButton } from "@/components/buttons";
import { Picker } from "@/components/picker";
import { useFormats } from "@/components/formats";
import { CHECK, FOOT, Grid, Head, ROW, TOOLBAR, UNDER_TOOLBAR } from "@/components/table/table";
import { formatDate, formatMoney } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { JournalView } from "@/server/kernel/books/reads";
import { removeDraft, reverse, saveJournal } from "@/app/ws/[ws]/(app)/accounts/actions";
import { amountText, JOURNAL_KINDS, parseAmount } from "./money";
import { statusOf } from "./journals";

type AccountChoice = { id: string; code: string; name: string };
type Line = { accountId: string | null; memo: string; debit: string; credit: string };

const CELL_INPUT = "h-8 w-full rounded-[6px] border border-transparent bg-transparent px-1.5 text-[15px] outline-none hover:border-line focus:border-primary focus:bg-white focus:ring-3 focus:ring-focus";
const FLAT_PICKER = "h-8 border-transparent bg-transparent px-1.5 shadow-none hover:border-line";
const BAR_INPUT = "h-8 rounded-[6px] border border-line px-2 text-[14.5px] text-ink outline-none focus:border-primary focus:ring-3 focus:ring-focus";
const blank = (): Line => ({ accountId: null, memo: "", debit: "", credit: "" });

// A journal being written (A2): its date, memo and lines, each line one account and one side. The totals follow as
// you type; Post is the kernel's to allow, so it says why when the sides differ. A draft keeps what's typed.
export function JournalEditor({ journal, accounts, today }: { journal: JournalView | null; accounts: AccountChoice[]; today: string }) {
  const router = useRouter();
  const fmt = useFormats();
  const [date, setDate] = useState(journal?.date ?? today);
  const [memo, setMemo] = useState(journal?.memo ?? "");
  const [lines, setLines] = useState<Line[]>(
    journal?.lines.length ? journal.lines.map((l) => ({ accountId: l.accountId, memo: l.memo, debit: amountText(l.debit), credit: amountText(l.credit) })) : [blank(), blank()],
  );
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (i: number, change: Partial<Line>) => setLines((old) => old.map((l, j) => (j === i ? { ...l, ...change } : l)));
  const sum = (k: "debit" | "credit") => lines.reduce((n, l) => n + (parseAmount(l[k]) ?? 0), 0);
  const [debits, credits] = [sum("debit"), sum("credit")];
  const options = accounts.map((a) => ({ id: a.id, label: `${a.code} · ${a.name}` }));

  async function save(post: boolean) {
    const bad = lines.findIndex((l) => parseAmount(l.debit) === null || parseAmount(l.credit) === null);
    if (bad >= 0) return setError(`Line ${bad + 1}: an amount is a number, such as 1500 or 1500.50.`);
    setBusy(true);
    const r = await saveJournal(
      { id: journal?.id, date, memo, lines: lines.map((l) => ({ accountId: l.accountId ?? "", memo: l.memo, debit: parseAmount(l.debit) ?? 0, credit: parseAmount(l.credit) ?? 0 })) },
      post,
    );
    setBusy(false);
    if (!r.ok) return setError(r.error);
    setError(null);
    router.push(`/accounts/journals/${r.id}`);
    router.refresh();
  }

  async function remove() {
    if (!journal) return;
    const r = await removeDraft(journal.id);
    if (!r.ok) return setError(r.error);
    router.push("/accounts/journals");
    router.refresh();
  }

  return (
    <div className="flex-1 overflow-auto">
      <div className={cn(TOOLBAR, "gap-3")}>
        <span className="pl-[35px] text-[15px] font-medium">{journal ? "Draft journal" : "New journal"}</span>
        <label className="ml-auto flex items-center gap-1.5 text-[14.5px] text-muted">
          Date
          <input type="date" aria-label="Date" value={date} onChange={(e) => setDate(e.target.value)} className={BAR_INPUT} />
        </label>
        <input aria-label="Memo" placeholder="Memo" value={memo} onChange={(e) => setMemo(e.target.value)} className={cn(BAR_INPUT, "w-80")} />
      </div>
      <div style={UNDER_TOOLBAR}>
        <Grid label="Journal lines" className="table-fixed">
          <thead>
            <tr>
              <th className={CHECK} />
              <Head icon={Landmark} style={{ width: 320 }}>
                Account
              </Head>
              <Head icon={FileText}>Memo</Head>
              <Head icon={Coins} right style={{ width: 160 }}>
                Debit
              </Head>
              <Head icon={Coins} right style={{ width: 160 }}>
                Credit
              </Head>
              <th style={{ width: 48 }} />
            </tr>
          </thead>
          <tbody>
            {lines.map((l, i) => (
              <tr key={i} className={ROW}>
                <td className={CHECK}>
                  <span className="text-[13px] text-muted">{i + 1}</span>
                </td>
                <td className="!pl-0">
                  <Picker label={`Line ${i + 1} account`} value={l.accountId} placeholder="Pick an account" options={options} onChange={(id) => set(i, { accountId: id })} className={FLAT_PICKER} />
                </td>
                <td>
                  <input aria-label={`Line ${i + 1} memo`} value={l.memo} onChange={(e) => set(i, { memo: e.target.value })} className={CELL_INPUT} />
                </td>
                <td>
                  <input aria-label={`Line ${i + 1} debit`} inputMode="decimal" value={l.debit} onChange={(e) => set(i, { debit: e.target.value, credit: e.target.value ? "" : l.credit })} className={cn(CELL_INPUT, "text-right tabular-nums")} />
                </td>
                <td>
                  <input aria-label={`Line ${i + 1} credit`} inputMode="decimal" value={l.credit} onChange={(e) => set(i, { credit: e.target.value, debit: e.target.value ? "" : l.debit })} className={cn(CELL_INPUT, "text-right tabular-nums")} />
                </td>
                <td className="!px-1 text-center">
                  {lines.length > 2 ? (
                    <IconButton aria-label={`Remove line ${i + 1}`} onClick={() => setLines((old) => old.filter((_, j) => j !== i))}>
                      <Trash2 size={15} strokeWidth={1.8} />
                    </IconButton>
                  ) : null}
                </td>
              </tr>
            ))}
            <tr className={ROW}>
              <td className={CHECK} />
              <td colSpan={5} className="!pl-0">
                <button type="button" onClick={() => setLines((old) => [...old, blank()])} className="h-8 cursor-pointer px-1.5 text-[15px] text-primary-text hover:underline">
                  Add a line
                </button>
              </td>
            </tr>
          </tbody>
          <tfoot>
            <tr className={FOOT}>
              <td className={CHECK} />
              <td />
              <td className={cn("text-right", debits !== credits && "text-[#DC2626]")}>{debits !== credits ? `Difference ${formatMoney(Math.abs(debits - credits), fmt)}` : ""}</td>
              <td className="pr-4 text-right font-medium text-ink tabular-nums">{formatMoney(debits, fmt)}</td>
              <td className="pr-4 text-right font-medium text-ink tabular-nums">{formatMoney(credits, fmt)}</td>
              <td />
            </tr>
          </tfoot>
        </Grid>
      </div>
      <div className="flex items-center gap-2 px-10 py-4">
        {error ? <span className="flex-1 text-[15px] text-[#DC2626]">{error}</span> : <span className="flex-1" />}
        {journal ? (
          <Button kind="ghost" disabled={busy} onClick={() => void remove()}>
            Remove draft
          </Button>
        ) : null}
        <Button disabled={busy} onClick={() => void save(false)}>
          Save draft
        </Button>
        <Button kind="primary" disabled={busy} onClick={() => void save(true)}>
          Post
        </Button>
      </div>
    </div>
  );
}

// A posted journal (A2), as it will always read: its number, date, lines and who posted it; Reverse for the books'
// posters, once, which posts an equal and opposite journal.
export function JournalSheet({ journal, canPost, today, links }: { journal: JournalView; canPost: boolean; today: string; links: { reverses: string | null; reversedBy: string | null } }) {
  const fmt = useFormats();
  const money = (n: number) => (n ? formatMoney(n, fmt) : "");
  const total = (k: "debit" | "credit") => journal.lines.reduce((n, l) => n + l[k], 0);
  return (
    <div className="flex-1 overflow-auto">
      <div className={cn(TOOLBAR, "gap-3")}>
        <span className="flex-1 truncate pl-[35px] text-[15px] text-nav">
          <span className="font-medium text-ink">{journal.number ?? "Draft"}</span>
          <span className="text-muted">
            {" "}
            · {JOURNAL_KINDS[journal.kind] ?? journal.kind} · {formatDate(journal.date, fmt)} · {statusOf(journal)}
            {journal.postedBy ? ` by ${journal.postedBy}` : ""}
          </span>
          {links.reverses ? (
            <Link href={`/accounts/journals/${journal.reverses}`} className="ml-2 text-primary-text hover:underline">
              Reverses {links.reverses}
            </Link>
          ) : null}
          {links.reversedBy ? (
            <Link href={`/accounts/journals/${journal.reversedBy}`} className="ml-2 text-primary-text hover:underline">
              Reversed by {links.reversedBy}
            </Link>
          ) : null}
        </span>
        {canPost && journal.status === "posted" && !journal.reversedBy && !journal.reverses ? <ReverseButton journal={journal} today={today} /> : null}
      </div>
      {journal.memo ? <div className="border-b border-line py-2.5 pl-10 text-[15px]">{journal.memo}</div> : null}
      <div>
        <Grid label="Journal lines">
          <thead>
            <tr>
              <th className={CHECK} />
              <Head icon={Landmark}>Account</Head>
              <Head icon={FileText}>Memo</Head>
              <Head icon={Coins} right>
                Debit
              </Head>
              <Head icon={Coins} right>
                Credit
              </Head>
            </tr>
          </thead>
          <tbody>
            {journal.lines.map((l, i) => (
              <tr key={i} className={ROW}>
                <td className={CHECK} />
                <td className="w-[360px]">
                  <Link href={`/accounts/a/${l.accountId}`} className="hover:underline">
                    {l.code} · {l.name}
                  </Link>
                </td>
                <td>{l.memo}</td>
                <td className="w-40 text-right tabular-nums">{money(l.debit)}</td>
                <td className="w-40 text-right tabular-nums">{money(l.credit)}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr className={FOOT}>
              <td className={CHECK} />
              <td />
              <td />
              <td className="text-right font-medium text-ink tabular-nums">{formatMoney(total("debit"), fmt)}</td>
              <td className="text-right font-medium text-ink tabular-nums">{formatMoney(total("credit"), fmt)}</td>
            </tr>
          </tfoot>
        </Grid>
      </div>
    </div>
  );
}

function ReverseButton({ journal, today }: { journal: JournalView; today: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [on, setOn] = useState(today);
  const [error, setError] = useState<string | null>(null);
  async function go() {
    const r = await reverse(journal.id, on);
    if (!r.ok) return setError(r.error);
    setOpen(false);
    router.push(`/accounts/journals/${r.id}`);
    router.refresh();
  }
  return (
    <Dialog.Root open={open} onOpenChange={(o) => (setOpen(o), setError(null))}>
      <Dialog.Trigger asChild>
        <Button small>Reverse</Button>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-[rgba(15,23,43,.32)]" />
        <Dialog.Content aria-describedby={undefined} className="fixed top-1/2 left-1/2 z-50 flex w-[440px] -translate-x-1/2 -translate-y-1/2 flex-col gap-3 rounded-[12px] bg-white p-5 shadow-[0_24px_48px_rgba(15,23,43,.2)] outline-none">
          <Dialog.Title className="m-0 text-base font-semibold">Reverse {journal.number}</Dialog.Title>
          <p className="m-0 text-[15px] leading-[1.5] text-nav">This posts a journal with every line on the other side. {journal.number} stays as it is.</p>
          <label className="flex items-center justify-between gap-2 text-[14.5px] text-nav">
            Date
            <input type="date" aria-label="Reversal date" value={on} onChange={(e) => setOn(e.target.value)} className={BAR_INPUT} />
          </label>
          {error ? <div className="text-[15px] text-[#DC2626]">{error}</div> : null}
          <div className="flex justify-end gap-2">
            <Button onClick={() => setOpen(false)}>Cancel</Button>
            <Button kind="primary" onClick={() => void go()}>
              Reverse
            </Button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
