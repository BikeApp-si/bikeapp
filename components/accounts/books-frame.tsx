"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { OUTLINED, Button } from "@/components/buttons";
import { SystemIcon } from "@/components/shell/system-icon";
import { TopBar } from "@/components/shell/top-bar";
import { cn } from "@/lib/utils";
import { startTheBooks } from "@/app/ws/[ws]/(app)/accounts/actions";

// The Accounts area's frame (0.7, A2): the top bar with its pages as outlined tabs, as Settings draws them, and the
// page's own actions after them. Setup is for admins.
const TABS = [
  { label: "Sales", href: "/accounts/sales", match: (p: string) => p.startsWith("/accounts/sales") },
  { label: "Purchases", href: "/accounts/purchases", match: (p: string) => p.startsWith("/accounts/purchases") },
  { label: "Chart of accounts", href: "/accounts", match: (p: string) => p === "/accounts" || p.startsWith("/accounts/a/") },
  { label: "Journals", href: "/accounts/journals", match: (p: string) => p.startsWith("/accounts/journals") },
  { label: "Statements", href: "/accounts/statements/trial-balance", match: (p: string) => p.startsWith("/accounts/statements") },
  { label: "Months", href: "/accounts/months", match: (p: string) => p.startsWith("/accounts/months") },
  { label: "Setup", href: "/accounts/setup", match: (p: string) => p.startsWith("/accounts/setup"), admin: true },
];

export function BooksFrame({ admin, started, children, actions }: { admin: boolean; started: boolean; children: React.ReactNode; actions?: React.ReactNode }) {
  const path = usePathname();
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <TopBar title="Accounts" icon={<SystemIcon page="accounts" />}>
        {actions}
        {started ? (
          <div role="tablist" className="ml-2 flex shrink-0 items-center gap-2">
            {TABS.filter((t) => admin || !t.admin).map((t) => (
              <Link key={t.href} href={t.href} role="tab" aria-selected={t.match(path)} className={cn(OUTLINED, t.match(path) ? "border-muted text-ink" : "text-muted hover:text-ink")}>
                {t.label}
              </Link>
            ))}
          </div>
        ) : null}
      </TopBar>
      {started ? children : <NotStarted admin={admin} />}
    </div>
  );
}

// Before the books start: an admin starts them with India's chart of accounts; anyone else waits for one.
function NotStarted({ admin }: { admin: boolean }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <div className="mx-auto mt-24 flex max-w-[440px] flex-col items-center gap-3 text-center">
      <h2 className="m-0 text-[20px] font-semibold">The books haven&apos;t started</h2>
      <p className="m-0 text-[15px] leading-[1.5] text-muted">
        {admin ? "They start with a chart of accounts under Schedule III, which you can change." : "An admin starts them."}
      </p>
      {admin ? (
        <Button
          kind="primary"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            const r = await startTheBooks();
            setBusy(false);
            if (!r.ok) return setError(r.error);
            router.refresh();
          }}
        >
          Start the books
        </Button>
      ) : null}
      {error ? <div className="text-[15px] text-[#DC2626]">{error}</div> : null}
    </div>
  );
}
