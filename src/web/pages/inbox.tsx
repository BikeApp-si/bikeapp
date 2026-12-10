// The Inbox (Bike 1's M31, F12): To do | Waiting on others | Updates, for everyone. Every item opens its row in its
// app. Opening Updates marks what it shows as seen; the dots stay for this visit.
import type { Child } from "hono/jsx";
import { inBooks } from "../../books/access.ts";
import { draftsToPost } from "../../books/drafts.ts";
import { decideHeld, heldFor, type HeldItem } from "../../kernel/agents.ts";
import { KernelError } from "../../kernel/company.ts";
import { markUpdatesSeen, toDo, updatesFor, waitingOnOthers } from "../../kernel/inbox.ts";
import { appsFor, asPerson } from "../../kernel/reads.ts";
import { dayIn, formatDay } from "../../lib/format.ts";
import { Icon, SystemIcon } from "../icons.tsx";
import { cn, Segmented, Shell, TopBar } from "../kit.tsx";
import { company, person, type RouteDef } from "../routes.ts";
import { shellFor } from "./frame.tsx";
import { EmailedItems } from "./email-in.tsx";
import { emailProposalsFor } from "../../kernel/email-in.ts";

const TABS = { todo: "To do", waiting: "Waiting on others", updates: "Updates" } as const;
type Tab = keyof typeof TABS;
type Look = { key: string; name: string; icon: Child };

const Box = ({ children }: { children?: Child }) => <div class="overflow-hidden rounded-[10px] border border-line bg-white">{children}</div>;
const Empty = ({ children }: { children?: Child }) => <p class="m-0 px-1 pt-2 text-[14.5px] text-muted">{children}</p>;
const rowClass = (i: number) => cn("flex items-center gap-3 px-4 hover:bg-[#F6F8FB]", i > 0 && "border-t border-line");
const Chevron = () => <Icon name="chevron-right" size={16} />;
const Avatar = ({ children }: { children?: Child }) => <span class="inline-flex size-7 shrink-0 items-center justify-center rounded-[8px] bg-line text-[13px] font-medium text-ink">{children}</span>;
const RowName = ({ look, title }: { look: Look | undefined; title: string }) => (
  <span class="flex min-w-0 items-center gap-1.5 text-[14.5px]">
    <span class="inline-flex shrink-0">{look?.icon}</span>
    <span class="truncate font-medium text-ink">{title}</span>
    <span class="shrink-0 text-muted">· {look?.name}</span>
  </span>
);
// Agents' bigger changes waiting on this person (F6): what the agent would do, with Approve and Decline. Approved, it
// is made as the agent asked, checked again now; declined, nothing is made.
function AgentChanges({ held }: { held: HeldItem[] }) {
  if (!held.length) return null;
  return (
    <section aria-label="Agents" class="flex flex-col gap-2">
      <h2 class="m-0 mt-2.5 flex items-center gap-2 px-1 text-[12.5px] font-medium text-muted">
        <span class="inline-flex">
          <Icon name="bot" size={16} />
        </span>
        Agents
      </h2>
      <Box>
        {held.map((h, i) => (
          <div class={cn(rowClass(i), "min-h-14 py-2")}>
            <span class="flex min-w-0 flex-1 flex-col gap-0.5">
              <span class="flex items-center gap-2 text-[14.5px]">
                <span class="font-medium text-ink">{h.agent}</span>
                <span class="text-ink">· Approve or decline</span>
              </span>
              <span class="text-[13px] text-muted">{h.what}</span>
            </span>
            <button type="button" hx-post={`/inbox/agent/${h.id}?choice=decline`} class="h-8 shrink-0 rounded-[8px] border border-line bg-white px-3 text-[13.5px] text-ink hover:bg-[#F6F8FB]">
              Decline
            </button>
            <button type="button" hx-post={`/inbox/agent/${h.id}?choice=approve`} class="h-8 shrink-0 rounded-[8px] bg-primary px-3 text-[13.5px] font-medium text-white hover:bg-primary-hover">
              Approve
            </button>
          </div>
        ))}
      </Box>
    </section>
  );
}

const hrefOf = (looks: Map<string, Look>, i: { app: string; sheetId: string; rowId: string }) => `/a/${looks.get(i.app)?.key ?? i.app}?sheet=${i.sheetId}&row=${i.rowId}`;

export const inboxRoutes: RouteDef[] = [
  {
    method: "get",
    path: "/inbox",
    access: "person",
    handle: async (c, d) => {
      const co = company(c);
      const me = person(c);
      const asked = c.req.query("tab");
      const tab: Tab = asked === "waiting" || asked === "updates" ? asked : "todo";
      const who = { company: co.address, person: me.id, now: d.now() };
      const shell = await shellFor(c, d);
      const colours = new Map(shell.apps.map((a) => [a.id, a]));
      const apps = await asPerson(d.sql, co.address, me.id, d.now(), (call) => appsFor(call));
      const looks = new Map<string, Look>(apps.map((a) => [a.id, { key: a.key, name: a.file.name, icon: <Icon name={a.file.icon} size={16} color={colours.get(a.key)?.color} /> }]));
      const [todos, waits, updates, drafts, held, emailed] = await Promise.all([toDo(d.sql, who), waitingOnOthers(d.sql, who), updatesFor(d.sql, who), inBooks(d.sql, who, draftsToPost), heldFor(d.sql, co.address, me.id), emailProposalsFor(d.sql, who)]);
      if (tab === "updates") await markUpdatesSeen(d.sql, who);
      const today = dayIn(d.now(), co.timeZone);
      const fresh = updates.filter((u) => u.isNew).length;
      const count = (n: number, label?: string) => (n ? <span class={label ? "font-normal text-primary" : "font-normal text-muted"}>{label ? `${n} ${label}` : n}</span> : null);
      const counts: Record<Tab, Child> = { todo: count(todos.length + drafts.length + held.length + emailed.length), waiting: count(waits.length), updates: count(fresh, "new") };
      let body: Child;
      if (tab === "todo") {
        const groups = apps.map((a) => [a.id, todos.filter((t) => t.app === a.id)] as const).filter(([, list]) => list.length);
        // A6: drafts rules raised in the books wait on those who may post them, under Accounts, after the apps.
        const accounts = drafts.length ? (
          <section aria-label="Accounts" class="flex flex-col gap-2">
            <h2 class="m-0 mt-2.5 flex items-center gap-2 px-1 text-[12.5px] font-medium text-muted">
              <span class="inline-flex">
                <SystemIcon page="accounts" />
              </span>
              Accounts
            </h2>
            <Box>
              {drafts.map((t, i) => (
                <a href={`/accounts/${t.kind === "invoice" ? "sales" : "purchases"}/${t.id}`} class={cn(rowClass(i), "min-h-14 py-2")}>
                  <span class="flex min-w-0 flex-1 flex-col gap-0.5">
                    <span class="flex items-center gap-2 text-[14.5px]">
                      <span class="font-medium text-ink">{`${t.kind === "invoice" ? "Invoice to" : "Bill from"} ${t.party}`}</span>
                      <span class="text-ink">· Check and post</span>
                    </span>
                    <span class="truncate text-[13px] text-muted">{[t.totalText, t.memo].filter(Boolean).join(" · ")}</span>
                  </span>
                  <Chevron />
                </a>
              ))}
            </Box>
          </section>
        ) : null;
        const agents = held.length ? <AgentChanges held={held} /> : null;
        const byEmail = emailed.length ? <EmailedItems items={emailed} /> : null;
        body = groups.length || accounts || agents || byEmail ? (
          [agents, byEmail, ...groups.map(([id, list]) => (
            <section aria-label={looks.get(id)?.name} class="flex flex-col gap-2">
              <h2 class="m-0 mt-2.5 flex items-center gap-2 px-1 text-[12.5px] font-medium text-muted">
                <span class="inline-flex">{looks.get(id)?.icon}</span>
                {looks.get(id)?.name}
              </h2>
              <Box>
                {list.map((t, i) => (
                  <a href={hrefOf(looks, t)} class={cn(rowClass(i), "min-h-14 py-2")}>
                    <span class="flex min-w-0 flex-1 flex-col gap-0.5">
                      <span class="flex items-center gap-2 text-[14.5px]">
                        <span class="font-medium text-ink">{t.title}</span>
                        {t.label ?? t.step ? <span class="text-ink">· {t.label ?? t.step}</span> : null}
                        {t.due === today ? <span class="inline-flex h-[18px] items-center rounded-[4px] bg-[#FEF3C7] px-1.5 text-[12px] font-medium text-[#92400E]">Due today</span> : null}
                      </span>
                      <span class="truncate text-[13px] text-muted">{[t.label ? (t.step ?? t.rowName) : t.rowName, t.rule].filter(Boolean).join(" · ")}</span>
                    </span>
                    <Chevron />
                  </a>
                ))}
              </Box>
            </section>
          )), accounts]
        ) : (
          <Empty>Nothing waits on you.</Empty>
        );
      } else if (tab === "waiting") {
        body = waits.length ? (
          <Box>
            {waits.map((w, i) => (
              <a href={hrefOf(looks, w)} class={cn(rowClass(i), "min-h-[60px] py-2.5")}>
                <Avatar>{w.on.charAt(0)}</Avatar>
                <span class="flex min-w-0 flex-1 flex-col gap-0.5">
                  <RowName look={looks.get(w.app)} title={w.title} />
                  <span class="truncate text-[13.5px] text-nav">
                    Waits on <span class="font-medium text-ink">{w.on}</span>
                    {w.label ? ` · ${w.label}` : ""}
                    {w.step ? <span class="text-muted"> · {w.step}</span> : null}
                  </span>
                </span>
                <span class="shrink-0 text-[13px] text-muted">Since {formatDay(dayIn(w.since, co.timeZone))}</span>
                <Chevron />
              </a>
            ))}
          </Box>
        ) : (
          <Empty>Nothing you sent waits on anyone.</Empty>
        );
      } else {
        body = updates.length ? (
          <Box>
            {updates.map((u, i) => (
              <a href={hrefOf(looks, u)} class={cn(rowClass(i), "min-h-[60px] py-2.5")}>
                <span class="w-2 shrink-0">{u.isNew ? <span aria-label="New" class="block size-2 rounded-full bg-primary" /> : null}</span>
                <Avatar>{u.byRule ? <Icon name="zap" size={14} /> : u.who.charAt(0)}</Avatar>
                <span class="flex min-w-0 flex-1 flex-col gap-0.5">
                  <RowName look={looks.get(u.app)} title={u.title} />
                  <span class={cn("truncate text-[13.5px]", u.isNew ? "text-ink" : "text-nav")}>
                    <span class="font-medium">{u.who}</span> · {u.text}
                  </span>
                </span>
                <span class="shrink-0 text-[13px] text-muted">{u.when}</span>
              </a>
            ))}
          </Box>
        ) : (
          <Empty>Nothing has changed on your rows.</Empty>
        );
      }
      return c.html(
        <Shell shell={shell} title="Inbox">
          <TopBar title="Inbox" icon={<SystemIcon page="inbox" />} />
          <div class="flex min-h-0 flex-1 flex-col overflow-auto">
            <div class="mx-auto flex w-full max-w-[820px] flex-col gap-2 px-6 pt-6 pb-10">
              <div class="mb-2">
                <Segmented label="Inbox" items={(Object.keys(TABS) as Tab[]).map((t) => ({ label: <>{TABS[t]} {counts[t]}</>, href: t === "todo" ? "/inbox" : `/inbox?tab=${t}`, active: t === tab }))} />
              </div>
              {body}
            </div>
          </div>
        </Shell>,
      );
    },
  },
  {
    method: "post",
    path: "/inbox/agent/:id",
    access: "person",
    partOf: "/inbox",
    handle: async (c, d) => {
      const now = d.now();
      const choice = c.req.query("choice") === "approve" ? "approve" : "decline";
      if (!/^[0-9a-f-]{36}$/i.test(c.req.param("id") ?? "")) return c.text("That isn't waiting on you.", 400);
      try {
        await decideHeld(d.sql, { company: company(c).address, person: person(c).id, way: "screen", today: dayIn(now, company(c).timeZone), now }, c.req.param("id") ?? "", choice);
      } catch (e) {
        if (e instanceof KernelError) return c.text(e.errors.join(" "), 400);
        throw e;
      }
      return (c.header("HX-Redirect", "/inbox"), c.body(null, 200));
    },
  },
];
