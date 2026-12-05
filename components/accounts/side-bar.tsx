"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { TOOLBAR } from "@/components/table/table";
import { cn } from "@/lib/utils";
import { SIDES, type Side } from "./side";

// Sales' and Purchases' own line (A3, A4), as an app's sheets: Invoices · Customers · Receipts, the one you're on in ink.
export function SideBar({ side, children }: { side: Side; children?: React.ReactNode }) {
  const s = SIDES[side];
  const path = usePathname();
  const items = [
    { label: s.Docs, href: s.base, on: path === s.base || (path.startsWith(`${s.base}/`) && !path.startsWith(`${s.base}/parties`) && !path.startsWith(`${s.base}/payments`)) },
    { label: s.Parties, href: `${s.base}/parties`, on: path.startsWith(`${s.base}/parties`) },
    { label: s.Pays, href: `${s.base}/payments`, on: path.startsWith(`${s.base}/payments`) },
  ];
  return (
    <div className={TOOLBAR}>
      <nav aria-label={side === "sales" ? "Sales" : "Purchases"} className="flex items-center gap-0.5 pl-[27px]">
        {items.map((i) => (
          <Link key={i.href} href={i.href} aria-current={i.on ? "page" : undefined} className={cn("rounded-[6px] px-2 py-1 text-[14.5px] hover:bg-active-nav", i.on ? "font-medium text-ink" : "text-muted hover:text-ink")}>
            {i.label}
          </Link>
        ))}
      </nav>
      <div className="ml-auto flex items-center gap-2">{children}</div>
    </div>
  );
}
