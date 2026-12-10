// Settings (9b, M26, M36, F12), admins only (the kernel refuses everyone else too): Company (logo, name, website,
// address), Money and dates, Admins, MCP (keys for a person's own AI) and AI (the company's Anthropic key, the monthly
// cap and this month's use, F16). Each row saves when it changes; every change is in the Audit log in words.
import type { Child } from "hono/jsx";
import { aiEdition } from "../../ai/edition.ts";
import { checkAnthropicKey } from "../../ai/key-check.ts";
import { aiKey, aiKeyView, removeAiKey, setAiCap, setAiKey, type AiKeyView } from "../../ai/settings.ts";
import { aiUse, type AiUse } from "../../ai/use.ts";
import { listAgents, makeAgent, revokeAgent } from "../../kernel/agents.ts";
import { originOf } from "../../mcp/oauth.tsx";
import { KernelError } from "../../kernel/company.ts";
import { addAdmin, approvesInChat, companyLogo, getSettings, removeAdmin, setApprovesInChat, setLogo, updateSettings, type Settings, type SettingsChange } from "../../kernel/settings.ts";
import { countryChoices, currencyChoices } from "../../lib/places.ts";
import { timeZoneChoices } from "../../lib/timezones.ts";
import { schemaFor } from "../../tables/apply.ts";
import { q } from "../../tables/ddl.ts";
import { Icon, SystemIcon } from "../icons.tsx";
import { Button, cn, PrimaryButton, Shell, TopBar } from "../kit.tsx";
import { company, person, type Ctx, type Deps, type RouteDef } from "../routes.ts";
import { PersonChip } from "../table/grid.tsx";
import { shellFor } from "./frame.tsx";
import { makePracticeCopy, practiceSettings, removePractice, type PracticeSettings } from "../../kernel/practice.ts";
import { singleMode } from "../host.ts";

const COLUMN = "mx-auto flex max-w-[800px] flex-col";
const LABEL = "flex min-h-8 items-center justify-between pt-3.5 pb-1 text-[15px] font-medium text-muted";
const ROW = "flex items-center gap-4 border-b border-fill py-3";
const LAST_ROW = "flex items-center gap-4 py-3";
const OUTLINED = "inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-[6px] border border-line bg-white px-3 text-[14.5px] font-medium whitespace-nowrap hover:bg-page";
const INPUT = "h-9 w-[320px] rounded-[6px] border border-line bg-white px-2.5 text-[15px] outline-none focus:border-primary focus:shadow-[0_0_0_3px_#DCEEFF]";

const TABS = [
  { key: "company", label: "Company", href: "/settings" },
  { key: "money", label: "Money and dates", href: "/settings/money" },
  { key: "admins", label: "Admins", href: "/settings/admins" },
  // A practice copy is made on bikeapp.si only (kernel/practice.ts): a company's own server holds one company.
  { key: "practice", label: "Practice", href: "/settings/practice", hosted: true },
  { key: "mcp", label: "MCP", href: "/settings/mcp" },
  { key: "ai", label: "AI", href: "/settings/ai" },
] as const;
type Tab = (typeof TABS)[number]["key"];

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const YEARS = MONTHS.map((m, i) => ({ id: String(i + 1), label: `${m} to ${MONTHS[(i + 11) % 12]}` }));
const NUMBERS = [
  { id: "standard", label: "1,234,567" },
  { id: "indian", label: "12,34,567" },
];
const DATES = [
  { id: "mdy", label: "Nov 14, 2026" },
  { id: "dmy", label: "14 Nov 2026" },
];

const who = (c: Ctx) => ({ company: company(c).address, person: person(c).id });

// A row's form: it saves on change and the page comes back as it is now.
const saves = (tab: Tab) => ({ "hx-post": `/settings/save?tab=${tab}`, "hx-trigger": "change", "hx-swap": "none" });

function TextRow({ tab, name, label, value, last }: { tab: Tab; name: keyof SettingsChange; label: string; value: string; last?: boolean }) {
  return (
    <form class={last ? LAST_ROW : ROW} {...saves(tab)}>
      <span class="flex-1 text-base font-medium">{label}</span>
      <input aria-label={label} name={name} value={value} class={INPUT} />
    </form>
  );
}

function PickRow({ tab, name, label, value, options, note, last }: { tab: Tab; name: keyof SettingsChange; label: string; value: string | null; options: { id: string; label: string }[]; note?: string; last?: boolean }) {
  return (
    <form class={last ? LAST_ROW : ROW} {...saves(tab)}>
      <span class="flex flex-1 flex-col gap-0.5">
        <span class="text-base font-medium">{label}</span>
        {note ? <span class="text-[15px] text-muted">{note}</span> : null}
      </span>
      <select aria-label={label} name={name} class={INPUT}>
        {value === null ? <option value="">Choose…</option> : null}
        {options.map((o) => (
          <option value={o.id} selected={o.id === value}>
            {o.label}
          </option>
        ))}
      </select>
    </form>
  );
}

function CompanyTab({ s }: { s: Settings }) {
  return (
    <div class={COLUMN}>
      <div class={LABEL}>Company</div>
      <form class={ROW} method="post" action="/settings/logo" enctype="multipart/form-data" x-data {...{ "@change": "$el.submit()" }}>
        <span class="inline-flex size-12 shrink-0 items-center justify-center overflow-hidden rounded-[10px] border border-line bg-white">
          {s.logo ? <img src="/settings/logo.img" alt="Logo" class="size-full object-contain" /> : <span class="text-[20px] font-semibold text-ink">{s.name.trim().charAt(0).toUpperCase()}</span>}
        </span>
        <span class="flex-1 text-base font-medium">Logo</span>
        <label class={cn(OUTLINED, "text-ink")}>
          <Icon name="upload" size={16} />
          {s.logo ? "Change" : "Upload"}
          <input type="file" name="file" accept="image/png,image/jpeg" class="sr-only" />
        </label>
      </form>
      <TextRow tab="company" name="name" label="Name" value={s.name} />
      <TextRow tab="company" name="website" label="Website" value={s.website} />
      <TextRow tab="company" name="street" label="Street" value={s.street} />
      <TextRow tab="company" name="city" label="City" value={s.city} />
      <TextRow tab="company" name="addressRegion" label="State or region" value={s.addressRegion} />
      <PickRow tab="company" name="country" label="Country" value={s.country} options={countryChoices()} />
      <PickRow tab="company" name="timeZone" label="Time zone" value={s.timeZone} options={timeZoneChoices(s.timeZone)} last />
    </div>
  );
}

function MoneyTab({ s }: { s: Settings }) {
  return (
    <div class={COLUMN}>
      <div class={LABEL}>Money and dates</div>
      <PickRow tab="money" name="currency" label="Currency" note="Amounts aren't converted." value={s.currency} options={currencyChoices()} />
      <PickRow tab="money" name="numberGrouping" label="Numbers" value={s.numberGrouping} options={NUMBERS} />
      <PickRow tab="money" name="dateStyle" label="Dates" value={s.dateStyle} options={DATES} />
      <PickRow tab="money" name="fiscalYearStart" label="Financial year" value={String(s.fiscalYearStart)} options={YEARS} last />
    </div>
  );
}

function AdminsTab({ s, others }: { s: Settings; others: { id: string; name: string }[] }) {
  return (
    <div class={COLUMN}>
      <div class={LABEL}>Admins</div>
      {s.admins.map((a) => (
        <div class={ROW}>
          <span class="flex flex-1 items-center gap-2 text-base">
            <PersonChip name={a.name} />
            {a.owner ? <span class="text-[15px] text-muted">Owner</span> : null}
          </span>
          {a.owner ? null : (
            <button type="button" class={cn(OUTLINED, "text-ink")} hx-post={`/settings/admins/remove?person=${a.id}`} hx-swap="none">
              Remove
            </button>
          )}
        </div>
      ))}
      {others.length ? (
        <form class={LAST_ROW} hx-post="/settings/admins/add" hx-trigger="change" hx-swap="none">
          <span class="flex-1 text-base font-medium">Add an admin</span>
          <select aria-label="Add an admin" name="person" class={INPUT}>
            <option value="">Choose someone…</option>
            {others.map((p) => (
              <option value={p.id}>{p.name}</option>
            ))}
          </select>
        </form>
      ) : null}
    </div>
  );
}

type Key = { id: string; name: string; hint: string; person: string };

function CopyRow({ label, text }: { label: string; text: string }) {
  return (
    <div class={cn(ROW, "flex-col items-stretch gap-2")}>
      <span class="text-base font-medium">{label}</span>
      <div x-data="{ copied: false }" class="flex items-start gap-2">
        <code class="min-w-0 flex-1 rounded-[6px] bg-fill px-3 py-2 font-mono text-[13.5px] break-all text-ink select-all">{text}</code>
        <Button {...{ "@click": `navigator.clipboard.writeText(${JSON.stringify(text)}); copied = true` }}>
          <span x-text="copied ? 'Copied' : 'Copy'">Copy</span>
        </Button>
      </div>
    </div>
  );
}

// Auto-approve from AI agents: off until an admin turns it on, like a deploy rule. With it on, an admin's own AI shows
// Bike's plan or preview in its chat and, after the admin's yes there, says it for them (approve in mcp/tools.ts).
function AutoApproveRow({ on }: { on: boolean }) {
  return (
    <div class={ROW}>
      <div class="flex min-w-0 flex-1 flex-col gap-0.5">
        <span class="text-base font-medium">Auto-approve from AI agents</span>
        <span class="text-[15px] leading-[1.5] text-muted">
          {on
            ? "On: an admin can say yes in Claude Code or claude.ai to Create, Build all, Apply and an agent’s bigger change, after reading Bike’s preview there. The Audit log says the yes came from their AI."
            : "Off: Create, Build all, Apply and an agent’s bigger change wait for an admin’s click in Bike. Turn it on to let an admin say yes in their own AI, after reading Bike’s preview there."}
        </span>
      </div>
      <button type="button" class={cn(OUTLINED, "text-ink")} hx-post={`/settings/mcp/auto-approve?on=${on ? "0" : "1"}`} hx-swap="none">
        {on ? "Turn off" : "Turn on"}
      </button>
    </div>
  );
}

function McpTab({ keys, made, address, autoApprove }: { keys: Key[]; made: { key: string; name: string } | null; address: string; autoApprove: boolean }) {
  const header = made ? `Authorization: Bearer ${made.key}` : "";
  return (
    <div class={COLUMN}>
      <div class={LABEL}>Saying yes</div>
      <AutoApproveRow on={autoApprove} />
      <div class={LABEL}>Keys for your own AI</div>
      {keys.map((k) => (
        <div class={ROW}>
          <div class="flex min-w-0 flex-1 flex-col gap-0.5">
            <span class="text-base font-medium">
              {k.name} · {k.person}
            </span>
            <span class="text-[15px] leading-[1.5] text-muted">Key ending {k.hint}</span>
          </div>
          <button type="button" class={cn(OUTLINED, "text-ink")} hx-post={`/settings/mcp/revoke?id=${k.id}`} hx-swap="none">
            Revoke
          </button>
        </div>
      ))}
      {made && /claude code/i.test(made.name) ? (
        <CopyRow label="Run this in your terminal. The key is shown only now." text={`claude mcp add --transport http bike ${address} --header "${header}"`} />
      ) : made ? (
        <>
          <CopyRow label={`Give ${made.name} this address. The key is shown only now.`} text={address} />
          <CopyRow label="And this header" text={header} />
        </>
      ) : null}
      {made ? null : <CopyRow label="Or connect claude.ai or Claude Desktop with no key: add a custom connector with this address, sign in here and click Allow." text={address} />}
      <form class={LAST_ROW} method="post" action="/settings/mcp/make">
        <span class="flex-1 text-base font-medium">Work in Bike from your own AI, as you</span>
        <input aria-label="Key name" name="name" value="Claude Code" maxlength={40} class={cn(INPUT, "w-[200px]")} />
        <button type="submit" class={cn(OUTLINED, "text-ink")}>
          Make a key
        </button>
      </form>
    </div>
  );
}

// Settings › AI (Bike 1's O3, docs/design/o3/a-ai-tab.png and a2): the company's Anthropic key, shown only by its last
// four characters, the monthly cap, and this month's AI use in dollars. The hosted service shows only the use.
const CAP_LINE = "When this month’s use reaches it, building and changing apps stops until the 1st. Everyday work never stops.";
const usd = (n: number) => `$${n.toFixed(2)}`;
const capText = (n: number) => `$${n % 1 ? n.toFixed(2) : n}`;
const FIELD = "h-9 rounded-[6px] border border-line bg-white px-3 text-[15px] text-ink outline-none placeholder:text-[#90A1B9] focus:border-primary focus:shadow-[0_0_0_3px_#DCEEFF]";
type KeyShown = AiKeyView & { works: string | null };

async function worksLine(key: string): Promise<string> {
  const checked = await checkAnthropicKey(key);
  if (checked === "ok") return "It works: checked just now.";
  if (checked === "refused") return "Anthropic refused it: replace it.";
  return "Anthropic couldn’t be asked just now.";
}

function KeyRow({ k, editing }: { k: KeyShown; editing: boolean }) {
  if (editing || (!k.source && !k.broken))
    return (
      <form class={cn(ROW, "flex-col items-stretch gap-2")} hx-post="/settings/ai/key" hx-swap="none">
        <span class="text-base font-medium">Anthropic key</span>
        <span class="flex gap-2">
          <input aria-label="Anthropic key" name="key" type="password" class={cn(FIELD, "flex-1 font-mono")} placeholder="sk-ant-…" autocomplete="off" spellcheck={false} required />
          <PrimaryButton class="w-auto px-4">Save</PrimaryButton>
          {k.source || k.broken ? (
            <a href="/settings/ai" class={cn(OUTLINED, "h-9 text-ink")}>
              Cancel
            </a>
          ) : null}
        </span>
        <span class="text-[14.5px] leading-normal text-muted">Your company’s own key, from console.anthropic.com. Bike checks it with Anthropic before saving it.</span>
      </form>
    );
  const line = k.broken
    ? "The key set here can’t be read: SESSION_SECRET changed since it was saved. Add it again."
    : `${k.source === "settings" ? "Set here." : "From .env."}${k.works ? ` ${k.works}` : ""}`;
  return (
    <div class={ROW}>
      <span class="flex flex-1 flex-col gap-0.5">
        <span class="text-base font-medium">Anthropic key</span>
        <span class={cn("text-[14.5px] leading-normal", k.broken ? "text-danger" : "text-muted")}>{line}</span>
      </span>
      {k.last4 ? <span class="font-mono text-[14.5px]">sk-ant-…{k.last4}</span> : null}
      <a href="/settings/ai?edit=key" class={cn(OUTLINED, "text-ink")}>
        Replace
      </a>
      {k.source === "settings" || k.broken ? (
        <button type="button" class={cn(OUTLINED, "text-ink")} hx-post="/settings/ai/key/remove" hx-swap="none">
          Remove
        </button>
      ) : null}
    </div>
  );
}

function CapRow({ cap, editing }: { cap: number | null; editing: boolean }) {
  return (
    <form class={LAST_ROW} hx-post="/settings/ai/cap" hx-swap="none">
      <span class="flex flex-1 flex-col gap-0.5">
        <span class="text-base font-medium">Monthly cap</span>
        <span class="text-[14.5px] leading-normal text-muted">{CAP_LINE}</span>
      </span>
      {editing ? (
        <>
          <span class="text-base">$</span>
          <input aria-label="Monthly cap in dollars" name="usd" inputmode="decimal" value={cap === null ? "" : String(cap)} class={cn(FIELD, "w-24 text-right")} />
          <span class="text-base">a month</span>
          <PrimaryButton class="w-auto px-4">Save</PrimaryButton>
        </>
      ) : (
        <>
          <span class={cn("text-base whitespace-nowrap", cap === null && "text-muted")}>{cap === null ? "None" : `${capText(cap)} a month`}</span>
          <a href="/settings/ai?edit=cap" class={cn(OUTLINED, "text-ink")}>
            {cap === null ? "Set a cap" : "Change"}
          </a>
        </>
      )}
    </form>
  );
}

function Month({ use, cap, now, timeZone, hasKey }: { use: AiUse; cap: number | null; now: Date; timeZone: string; hasKey: boolean | null }) {
  const day = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
  const span = `${day.format(use.from)}–${new Intl.DateTimeFormat("en-US", { day: "numeric", timeZone: "UTC" }).format(now)}`;
  const when = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false, timeZone });
  return (
    <>
      <div class={cn(LABEL, "mt-4")}>
        This month · {span}
        {use.usd > 0 ? <span class="text-ink">{cap === null ? usd(use.usd) : `${usd(use.usd)} of ${capText(cap)}`}</span> : null}
      </div>
      {cap !== null && use.usd > 0 ? (
        <div class="mt-2 mb-1.5 h-1.5 rounded-full bg-fill">
          <div class="h-1.5 rounded-full bg-primary" style={`width: ${Math.min(100, (use.usd / cap) * 100)}%`} />
        </div>
      ) : null}
      {use.byPurpose.length ? (
        use.byPurpose.map((p, i) => (
          <div class={i === use.byPurpose.length - 1 ? LAST_ROW : ROW}>
            <span class="flex-1 text-base">{p.what}</span>
            <span class="text-[15px] text-muted">
              {p.calls} {p.calls === 1 ? "call" : "calls"}
            </span>
            <span class="w-20 text-right text-base">{usd(p.usd)}</span>
          </div>
        ))
      ) : (
        <div class={LAST_ROW}>
          <span class="text-base">No AI used yet.</span>
        </div>
      )}
      {use.newest.length ? (
        <>
          <div class={cn(LABEL, "mt-4")}>Newest calls</div>
          {use.newest.map((c, i) => (
            <div class={cn(i === use.newest.length - 1 ? LAST_ROW : ROW, "text-[15px]")}>
              <span class="w-32 shrink-0 text-muted">{when.format(c.at)}</span>
              <span class="flex-1">{c.what}</span>
              <span class="w-40 shrink-0 text-muted">{c.who}</span>
              <span class="w-20 text-right">{usd(c.usd)}</span>
            </div>
          ))}
          <div class="mt-3 text-[14px] text-muted">Costs at Anthropic’s list prices. Your Anthropic bill is the final word.</div>
        </>
      ) : null}
      {hasKey === false ? (
        <>
          <div class={cn(LABEL, "mt-4")}>Without a key</div>
          <div class="text-[15px] leading-[1.6] text-muted">
            Everything works except what needs an AI model: building and changing apps from words or documents, reports from questions, filters in plain words, reading a dropped
            document into a form, and each app’s How to use. Apps can come from an app set instead.
          </div>
        </>
      ) : null}
    </>
  );
}

function AiTab({ k, use, now, timeZone, edit }: { k: KeyShown | null; use: AiUse; now: Date; timeZone: string; edit: string | undefined }) {
  return (
    <div class={COLUMN}>
      {k ? (
        <>
          <div class={LABEL}>AI</div>
          <KeyRow k={k} editing={edit === "key"} />
          <CapRow cap={k.cap} editing={edit === "cap"} />
        </>
      ) : null}
      <Month use={use} cap={k?.cap ?? null} now={now} timeZone={timeZone} hasKey={k ? !!k.source : null} />
    </div>
  );
}

// Settings › Practice (0.7, S5, S5b; G6): in the company, its copies and Make a practice copy; in a copy, where it came
// from, the day it goes, and Remove it now (asked twice).
function PracticeTab({ practice, name }: { practice: NonNullable<PracticeSettings>; name: string }) {
  if (practice.kind === "copy")
    return (
      <div class={COLUMN}>
        <div class={LABEL}>Practice</div>
        <div class={LAST_ROW} x-data="{ sure: false }">
          <span class="flex-1 text-base font-medium">
            A practice copy of {practice.company}, removed on {practice.until}
          </span>
          <button type="button" class={cn(OUTLINED, "text-ink")} x-show="!sure" {...{ "@click": "sure = true" }}>
            Remove it now
          </button>
          <button type="button" class={cn(OUTLINED, "text-ink")} x-cloak x-show="sure" {...{ "@click": "sure = false" }}>
            Keep it
          </button>
          <button type="button" class={cn(OUTLINED, "border-danger text-danger")} x-cloak x-show="sure" hx-post="/settings/practice/remove" hx-swap="none" hx-disabled-elt="this">
            Remove
          </button>
        </div>
      </div>
    );
  return (
    <div class={COLUMN}>
      <div class={LABEL}>Practice</div>
      {practice.copies.map((c) => (
        <div class={ROW}>
          <span class="flex-1 text-base font-medium">{c.name}</span>
          <span class="text-[15px] text-muted">Until {c.until}</span>
          <a href={c.url} class="text-[15px] font-medium text-primary-text hover:underline">
            Open
          </a>
        </div>
      ))}
      <div class={LAST_ROW}>
        <span class="flex-1 text-base font-medium">A copy of {name} to try changes in</span>
        <button type="button" class={cn(OUTLINED, "text-ink")} hx-post="/settings/practice/make" hx-swap="none" hx-disabled-elt="this">
          Make a practice copy
        </button>
      </div>
    </div>
  );
}

async function aiPage(c: Ctx, d: Deps) {
  const { company: co, person: by } = who(c);
  const now = d.now();
  const use = await aiUse(d.sql, co, by, now);
  let k: KeyShown | null = null;
  if (aiEdition().ownKey) {
    const view = await aiKeyView(d.sql, co);
    const key = await aiKey(d.sql, co);
    k = { ...view, works: key ? await worksLine(key.key) : null };
  }
  return page(c, d, "ai", <AiTab k={k} use={use} now={now} timeZone={company(c).timeZone} edit={c.req.query("edit")} />);
}

async function page(c: Ctx, d: Deps, tab: Tab, body: Child) {
  const shell = await shellFor(c, d);
  return c.html(
    <Shell shell={shell} title="Settings">
      <TopBar title="Settings" icon={<SystemIcon page="settings" />}>
        <nav aria-label="Settings" class="flex shrink-0 items-center gap-2">
          {TABS.filter((t) => !("hosted" in t) || !singleMode()).map((t) => (
            <a href={t.href} {...(t.key === tab ? { "aria-current": "page" } : {})} class={cn(OUTLINED, t.key === tab ? "border-muted text-ink" : "text-muted hover:text-ink")}>
              {t.label}
            </a>
          ))}
        </nav>
      </TopBar>
      <div class="flex-1 overflow-auto px-8 pt-2 pb-5">{body}</div>
    </Shell>,
  );
}

// After a change, the tab again (HTMX follows HX-Redirect); a refusal comes back in plain words.
async function done(c: Ctx, back: string, fn: () => Promise<unknown>) {
  try {
    await fn();
  } catch (e) {
    if (e instanceof KernelError) return c.text(e.errors.join(" "), 400);
    throw e;
  }
  return (c.header("HX-Redirect", back), c.body(null, 200));
}

const hrefOf = (tab: string | undefined) => TABS.find((t) => t.key === tab)?.href ?? "/settings";

export const settingsRoutes: RouteDef[] = [
  { method: "get", path: "/settings", access: "admin", handle: async (c, d) => page(c, d, "company", <CompanyTab s={await getSettings(d.sql, who(c).company, who(c).person)} />) },
  { method: "get", path: "/settings/money", access: "admin", handle: async (c, d) => page(c, d, "money", <MoneyTab s={await getSettings(d.sql, who(c).company, who(c).person)} />) },
  {
    method: "get",
    path: "/settings/admins",
    access: "admin",
    handle: async (c, d) => {
      const s = await getSettings(d.sql, who(c).company, who(c).person);
      const everyone = await d.sql.unsafe<{ id: string; name: string }[]>(`select id::text, name from ${q(schemaFor(who(c).company))}.people order by seq`);
      return page(c, d, "admins", <AdminsTab s={s} others={everyone.filter((p) => !s.admins.some((a) => a.id === p.id))} />);
    },
  },
  {
    method: "get",
    path: "/settings/mcp",
    access: "admin",
    handle: async (c, d) => {
      const keys = await listAgents(d.sql, who(c).company, who(c).person);
      const address = `${originOf(c)}/mcp`;
      return page(c, d, "mcp", <McpTab keys={keys} made={null} address={address} autoApprove={await approvesInChat(d.sql, who(c).company)} />);
    },
  },
  { method: "get", path: "/settings/ai", access: "admin", handle: aiPage },
  {
    method: "get",
    path: "/settings/practice",
    access: "admin",
    handle: async (c, d) => {
      const practice = await practiceSettings(d.sql, { ...who(c), now: d.now(), timeZone: company(c).timeZone });
      if (!practice) return c.notFound();
      return page(c, d, "practice", <PracticeTab practice={practice} name={company(c).name} />);
    },
  },
  {
    // Copying takes a moment; then the admin is in the copy, signed in, at its own address.
    method: "post",
    path: "/settings/practice/make",
    access: "admin",
    partOf: "/settings/practice",
    handle: async (c, d) => {
      let url: string;
      try {
        url = (await makePracticeCopy(d.sql, { ...who(c), now: d.now() })).url;
      } catch (e) {
        if (e instanceof KernelError) return c.text(e.errors.join(" "), 400);
        throw e;
      }
      return (c.header("HX-Redirect", url), c.body(null, 200));
    },
  },
  {
    method: "post",
    path: "/settings/practice/remove",
    access: "admin",
    partOf: "/settings/practice",
    handle: async (c, d) => {
      let url: string | null;
      try {
        url = (await removePractice(d.sql, { ...who(c), now: d.now() })).companyUrl;
      } catch (e) {
        if (e instanceof KernelError) return c.text(e.errors.join(" "), 400);
        throw e;
      }
      return (c.header("HX-Redirect", url ?? "/home"), c.body(null, 200));
    },
  },
  {
    method: "post",
    path: "/settings/ai/key",
    access: "admin",
    partOf: "/settings/ai",
    handle: async (c, d) => {
      const key = String((await c.req.parseBody()).key ?? "");
      return done(c, "/settings/ai", () => setAiKey(d.sql, who(c).company, who(c).person, key, checkAnthropicKey, d.now()));
    },
  },
  { method: "post", path: "/settings/ai/key/remove", access: "admin", partOf: "/settings/ai", handle: (c, d) => done(c, "/settings/ai", () => removeAiKey(d.sql, who(c).company, who(c).person, d.now())) },
  {
    method: "post",
    path: "/settings/ai/cap",
    access: "admin",
    partOf: "/settings/ai",
    handle: async (c, d) => {
      const text = String((await c.req.parseBody()).usd ?? "").replace(/[$,\s]/g, "");
      return done(c, "/settings/ai", () => setAiCap(d.sql, who(c).company, who(c).person, text ? Number(text) : null, d.now()));
    },
  },
  {
    method: "post",
    path: "/settings/save",
    access: "admin",
    partOf: "/settings",
    handle: async (c, d) => {
      const form = await c.req.parseBody();
      const change: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(form)) if (typeof v === "string") change[k] = k === "fiscalYearStart" ? Number(v) : k === "country" && !v ? null : v;
      return done(c, hrefOf(c.req.query("tab")), () => updateSettings(d.sql, who(c).company, who(c).person, change as SettingsChange, d.now()));
    },
  },
  {
    method: "post",
    path: "/settings/logo",
    access: "admin",
    partOf: "/settings",
    handle: async (c, d) => {
      const file = (await c.req.parseBody()).file;
      const bytes = file instanceof File ? new Uint8Array(await file.arrayBuffer()) : new Uint8Array();
      await setLogo(d.sql, who(c).company, who(c).person, { name: file instanceof File ? file.name : "", bytes }, d.now()).catch((e) => (e instanceof KernelError ? null : Promise.reject(e)));
      return c.redirect("/settings", 303);
    },
  },
  {
    method: "get",
    path: "/settings/logo.img",
    access: "admin",
    partOf: "/settings",
    handle: async (c, d) => {
      const logo = await companyLogo(d.sql, who(c).company);
      if (!logo) return c.notFound();
      return c.body(logo.bytes as Uint8Array<ArrayBuffer>, 200, { "Content-Type": logo.mime, "Cache-Control": "private, max-age=60" });
    },
  },
  { method: "post", path: "/settings/admins/add", access: "admin", partOf: "/settings/admins", handle: async (c, d) => {
      const picked = String((await c.req.parseBody()).person ?? "");
      return done(c, "/settings/admins", async () => picked && addAdmin(d.sql, who(c).company, who(c).person, picked, d.now()));
    },
  },
  { method: "post", path: "/settings/admins/remove", access: "admin", partOf: "/settings/admins", handle: (c, d) => done(c, "/settings/admins", () => removeAdmin(d.sql, who(c).company, who(c).person, c.req.query("person") ?? "", d.now())) },
  { method: "post", path: "/settings/mcp/auto-approve", access: "admin", partOf: "/settings/mcp", handle: (c, d) => done(c, "/settings/mcp", () => setApprovesInChat(d.sql, who(c).company, who(c).person, c.req.query("on") === "1", d.now())) },
  { method: "post", path: "/settings/mcp/revoke", access: "admin", partOf: "/settings/mcp", handle: (c, d) => done(c, "/settings/mcp", () => revokeAgent(d.sql, who(c).company, who(c).person, c.req.query("id") ?? "", d.now())) },
  {
    method: "post",
    path: "/settings/mcp/make",
    access: "admin",
    partOf: "/settings/mcp",
    handle: async (c, d) => {
      const name = String((await c.req.parseBody()).name ?? "").trim() || "Claude Code";
      const made = await makeAgent(d.sql, who(c).company, who(c).person, { name }, d.now());
      const keys = await listAgents(d.sql, who(c).company, who(c).person);
      const address = `${originOf(c)}/mcp`;
      // The key is drawn once, in this answer; the page never shows it again.
      return page(c, d, "mcp", <McpTab keys={keys} made={{ key: made.key, name }} address={address} autoApprove={await approvesInChat(d.sql, who(c).company)} />);
    },
  },
];
