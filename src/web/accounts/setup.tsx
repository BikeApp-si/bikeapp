// Accounts › Setup (Bike 1's components/accounts/books-setup.tsx, A2): the company's tax number, region and number for
// what it withholds, each kind of document's number prefix, and who besides the admins sees the books, as an
// accountant (posts and closes months) or a viewer (reads). Each row saves when it changes, for admins; everyone else
// with the books reads it. The kernel checks again.
import type { BookSettings } from "../../books/setup.ts";
import { cn } from "../kit.tsx";
import { JOURNAL_KINDS } from "./kit.tsx";
import type { Look } from "./look.ts";
import { capital } from "./side.ts";

const COLUMN = "mx-auto flex w-full max-w-[800px] flex-col";
const LABEL = "flex min-h-8 items-center justify-between pt-3.5 pb-1 text-[15px] font-medium text-muted";
const ROW = "flex items-center gap-4 border-b border-fill py-3";
const LAST_ROW = "flex items-center gap-4 py-3";
const INPUT = "h-9 w-[320px] rounded-[6px] border border-line bg-white px-2.5 text-[15px] outline-none focus:border-primary focus:shadow-[0_0_0_3px_#DCEEFF]";
const ROLES = [
  { id: "accountant", label: "Accountant" },
  { id: "viewer", label: "Viewer" },
  { id: "none", label: "No access" },
];

export type BooksPerson = { id: string; name: string; title: string | null; role: "admin" | "accountant" | "viewer" | null };

const saves = { "hx-post": "/accounts/setup/change", "hx-trigger": "change", "hx-swap": "none" };

function TextRow({ name, label, value, admin, last, extra }: { name: string; label: string; value: string; admin: boolean; last?: boolean; extra?: Record<string, string> }) {
  return (
    <form class={last ? LAST_ROW : ROW} {...(admin ? saves : {})}>
      <span class="flex-1 text-base font-medium">{label}</span>
      {extra ? Object.entries(extra).map(([k, v]) => <input type="hidden" name={k} value={v} />) : null}
      {admin ? <input aria-label={label} name={name} value={value} class={cn(INPUT, "uppercase")} autocomplete="off" /> : <span class="w-[320px] px-2.5 text-[15px] text-nav">{value}</span>}
    </form>
  );
}

export function BooksSetup({ settings, people, look, admin }: { settings: BookSettings; people: BooksPerson[]; look: Look; admin: boolean }) {
  const kinds = Object.keys(settings.prefixes).filter((k) => k in JOURNAL_KINDS);
  const company = [
    look.companyTaxNumber ? "taxNumber" : null,
    look.regions.length ? "region" : null,
    look.withholdingNumber ? "withholdingNumber" : null,
  ].filter(Boolean);
  const last = (k: string) => company[company.length - 1] === k;
  const regionName = look.regions.find((r) => r.code === settings.region)?.name ?? "";
  return (
    <div class="min-h-0 flex-1 overflow-auto px-8 pt-2 pb-5">
      <div class={COLUMN}>
        {company.length ? <div class={LABEL}>Company</div> : null}
        {look.companyTaxNumber ? <TextRow name="taxNumber" label={look.companyTaxNumber} value={settings.taxNumber} admin={admin} last={last("taxNumber")} /> : null}
        {look.regions.length ? (
          <form class={last("region") ? LAST_ROW : ROW} {...(admin ? saves : {})}>
            <span class="flex-1 text-base font-medium">{capital(look.regionWord)}</span>
            {admin ? (
              <select aria-label={capital(look.regionWord)} name="region" class={INPUT}>
                <option value="">Pick a {look.regionWord}</option>
                {look.regions.map((r) => (
                  <option value={r.code} selected={r.code === settings.region}>
                    {r.name}
                  </option>
                ))}
              </select>
            ) : (
              <span class="w-[320px] px-2.5 text-[15px] text-nav">{regionName}</span>
            )}
          </form>
        ) : null}
        {look.nexus && look.regions.length ? (
          <form class={ROW} {...(admin ? saves : {})}>
            <span class="flex-1 text-base font-medium">Other {look.regionWord}s where the company collects {look.taxName.toLowerCase()}</span>
            {admin ? (
              <>
                <input type="hidden" name="nexus" value="" />
                <select aria-label={`Other ${look.regionWord}s where the company collects ${look.taxName.toLowerCase()}`} name="nexus" multiple size={6} class={cn(INPUT, "h-auto py-1")}>
                  {look.regions
                    .filter((r) => r.code !== settings.region)
                    .map((r) => (
                      <option value={r.code} selected={settings.nexus.includes(r.code)}>
                        {r.name}
                      </option>
                    ))}
                </select>
              </>
            ) : (
              <span class="w-[320px] px-2.5 text-[15px] text-nav">{settings.nexus.map((c) => look.regions.find((r) => r.code === c)?.name ?? c).join(", ")}</span>
            )}
          </form>
        ) : null}
        {look.ownRates ? (
          <TextRow name="ownRates" label={`${look.taxName} rates, in per cent`} value={settings.ownRates.map((r) => String((r * 100) / look.rateScale)).join(", ")} admin={admin} extra={{ rateScale: String(look.rateScale) }} />
        ) : null}
        {look.withholdingNumber ? <TextRow name="withholdingNumber" label={look.withholdingNumber} value={settings.withholdingNumber} admin={admin} last={last("withholdingNumber")} /> : null}

        <div class={LABEL}>Numbers</div>
        {kinds.map((k, i) => (
          <TextRow name="prefix" label={`${JOURNAL_KINDS[k]} prefix`} value={settings.prefixes[k] ?? ""} admin={admin} extra={{ kind: k }} last={i === kinds.length - 1} />
        ))}

        {admin ? (
          <>
            <div class={LABEL}>Who sees the books</div>
            {people.map((p, i) => (
              <form class={i === people.length - 1 ? LAST_ROW : ROW} hx-post={`/accounts/setup/role?person=${p.id}`} hx-trigger="change" hx-swap="none">
                <span class="flex flex-1 flex-col gap-0.5">
                  <span class="text-base font-medium">{p.name}</span>
                  {p.title ? <span class="text-[15px] text-muted">{p.title}</span> : null}
                </span>
                {p.role === "admin" ? (
                  <span class="w-[320px] px-2.5 text-[15px] text-muted">Admin</span>
                ) : (
                  <select aria-label={`${p.name}'s access to the books`} name="role" class={INPUT}>
                    {ROLES.map((r) => (
                      <option value={r.id} selected={r.id === (p.role ?? "none")}>
                        {r.label}
                      </option>
                    ))}
                  </select>
                )}
              </form>
            ))}
          </>
        ) : null}
      </div>
    </div>
  );
}
