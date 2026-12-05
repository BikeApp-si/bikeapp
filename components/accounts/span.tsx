"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";

const DATE = "h-8 rounded-[6px] border border-line px-2 text-[14.5px] text-ink outline-none focus:border-primary focus:ring-3 focus:ring-focus";

// The dates a page reads, kept in its address so a ledger can be shared: From and To, or As of alone.
export function SpanPicker({ from, to }: { from?: string; to: string }) {
  const router = useRouter();
  const path = usePathname();
  const params = useSearchParams();
  const go = (k: string, v: string) => {
    if (!v) return;
    const next = new URLSearchParams(params.toString());
    next.set(k, v);
    router.replace(`${path}?${next.toString()}`);
  };
  return (
    <div className="flex items-center gap-2 text-[14.5px] text-muted">
      {from !== undefined ? (
        <>
          <label className="flex items-center gap-1.5">
            From
            <input type="date" aria-label="From" value={from} onChange={(e) => go("from", e.target.value)} className={DATE} />
          </label>
          <label className="flex items-center gap-1.5">
            To
            <input type="date" aria-label="To" value={to} onChange={(e) => go("to", e.target.value)} className={DATE} />
          </label>
        </>
      ) : (
        <label className="flex items-center gap-1.5">
          As of
          <input type="date" aria-label="As of" value={to} onChange={(e) => go("to", e.target.value)} className={DATE} />
        </label>
      )}
    </div>
  );
}
