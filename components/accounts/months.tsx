"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Dialog } from "radix-ui";
import { Calendar, CircleDot } from "lucide-react";
import { Button } from "@/components/buttons";
import { CHECK, Grid, Head, NO_TOOLBAR, ROW } from "@/components/table/table";
import { cn } from "@/lib/utils";
import { closeMonth, closeTheYear, reopenMonth } from "@/app/ws/[ws]/(app)/accounts/actions";

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const monthName = (m: string) => `${MONTHS[Number(m.slice(5, 7)) - 1]} ${m.slice(0, 4)}`;

// Months (A2): each month with journals in it, open or closed. An accountant or admin closes one once its drafts are
// posted or removed; only an admin reopens one, and says why (it goes in the Audit log). An admin also closes the last
// financial year once it has ended, carrying its profit to reserves (A5).
export function Months({ months, canClose, admin, lastYear }: { months: { month: string; closedAt: string | null }[]; canClose: boolean; admin: boolean; lastYear: { year: number; label: string; closed: boolean } | null }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [reopening, setReopening] = useState<string | null>(null);
  const [why, setWhy] = useState("");
  async function close(month: string) {
    const r = await closeMonth(month);
    if (!r.ok) return setError(r.error);
    setError(null);
    router.refresh();
  }
  async function reopen() {
    const r = await reopenMonth(reopening!, why);
    if (!r.ok) return setError(r.error);
    setError(null);
    setReopening(null);
    setWhy("");
    router.refresh();
  }
  return (
    <div className={cn("flex-1 overflow-auto", NO_TOOLBAR)}>
      {admin && lastYear ? (
        <div className="flex items-center gap-3 px-10 pb-3 text-[15px]">
          <span className="text-nav">{lastYear.closed ? `The year ${lastYear.label} is closed: its profit is in reserves.` : `The year ${lastYear.label} has ended.`}</span>
          {lastYear.closed ? null : (
            <Button
              small
              onClick={async () => {
                const r = await closeTheYear(lastYear.year);
                if (!r.ok) return setError(r.error);
                setError(null);
                router.refresh();
              }}
            >
              Close the year {lastYear.label}
            </Button>
          )}
        </div>
      ) : null}
      {error && !reopening ? <div className="px-10 pb-2 text-[15px] text-[#DC2626]">{error}</div> : null}
      <Grid label="Months">
        <thead>
          <tr>
            <th className={CHECK} />
            <Head icon={Calendar}>Month</Head>
            <Head icon={CircleDot}>Status</Head>
            <th className="w-40" />
          </tr>
        </thead>
        <tbody>
          {months.map((m) => (
            <tr key={m.month} className={ROW}>
              <td className={CHECK} />
              <td className="font-medium">{monthName(m.month)}</td>
              <td className={m.closedAt ? "text-muted" : ""}>{m.closedAt ? "Closed" : "Open"}</td>
              <td className="text-right">
                {!m.closedAt && canClose ? (
                  <Button small onClick={() => void close(m.month)}>
                    Close {MONTHS[Number(m.month.slice(5, 7)) - 1]}
                  </Button>
                ) : m.closedAt && admin ? (
                  <Button small kind="ghost" onClick={() => (setReopening(m.month), setError(null))}>
                    Reopen
                  </Button>
                ) : null}
              </td>
            </tr>
          ))}
        </tbody>
      </Grid>
      <Dialog.Root open={!!reopening} onOpenChange={(o) => !o && setReopening(null)}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-40 bg-[rgba(15,23,43,.32)]" />
          <Dialog.Content aria-describedby={undefined} className="fixed top-1/2 left-1/2 z-50 flex w-[440px] -translate-x-1/2 -translate-y-1/2 flex-col gap-3 rounded-[12px] bg-white p-5 shadow-[0_24px_48px_rgba(15,23,43,.2)] outline-none">
            <Dialog.Title className="m-0 text-base font-semibold">Reopen {reopening ? monthName(reopening) : ""}</Dialog.Title>
            <label className="flex flex-col gap-1 text-[14.5px] text-nav">
              Why
              <input aria-label="Why" value={why} onChange={(e) => setWhy(e.target.value)} className="h-9 w-full rounded-[6px] border border-line px-2.5 text-[15px] outline-none focus:border-primary focus:ring-3 focus:ring-focus" />
            </label>
            {error ? <div className="text-[15px] text-[#DC2626]">{error}</div> : null}
            <div className="flex justify-end gap-2">
              <Button onClick={() => setReopening(null)}>Cancel</Button>
              <Button kind="primary" onClick={() => void reopen()}>
                Reopen
              </Button>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </div>
  );
}
