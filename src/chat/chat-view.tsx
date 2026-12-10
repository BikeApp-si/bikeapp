// A chat on Home as it is drawn (5b–5l, 4b–4d), from Bike 1's components/chat: each message with its parts (the Step /
// Status list, the plan card with Create, a file checked for import, buttons that answer a question, links), drawn on
// the server. While a reply is still working the list asks again every second and swaps itself in.
import type { Child } from "hono/jsx";
import { statusHead, type Part } from "../kernel/chats.ts";
import { Icon } from "../web/icons.tsx";
import { cn } from "../web/kit.tsx";
import type { ReportView } from "../kernel/report/view.ts";
import { ReportReply } from "./report-view.tsx";
import type { ChatView, PlanView } from "./view.ts";

const bold = (text: string): Child[] => text.split(/\*\*(.+?)\*\*/g).map((t, i) => (i % 2 ? <b class="font-semibold">{t}</b> : t));
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const BUTTON = "inline-flex h-8 cursor-pointer items-center rounded-[8px] border border-line bg-white px-3 text-[14.5px] hover:bg-page";
const PRIMARY = "inline-flex h-8 cursor-pointer items-center rounded-[8px] bg-primary px-3 text-[14.5px] text-white hover:bg-primary-hover";

// Work in progress shows: the Doing icon turns; Done stays still.
export function Status({ part }: { part: Extract<Part, { kind: "status" }> }) {
  const mark = { done: "circle-check", doing: "loader-circle", next: "circle", failed: "circle-x", waiting: "circle-pause" } as const;
  return (
    <div class="rounded-[10px] border border-line bg-white">
      <div class="border-b border-line px-3 py-2 text-[13.5px] text-muted">{statusHead(part.head)} · Status</div>
      {part.rows.map((r) => (
        <div class="flex items-center gap-2.5 border-b border-line px-3 py-2 text-[14.5px] last:border-b-0">
          <Icon name={mark[r.state]} size={16} {...(r.state === "doing" ? { class: "animate-spin" } : {})} color={r.state === "done" ? "#16A34A" : r.state === "failed" ? "#DC2626" : "#90A1B9"} />
          <span class={cn("flex-1", r.state === "next" && "text-muted")}>{r.label}</span>
          {r.count ? <span class="text-muted">{r.count}</span> : null}
        </div>
      ))}
      {part.note ? <div class="px-3 py-2 text-[13.5px] text-muted">{part.note}</div> : null}
    </div>
  );
}

// 5c: the plan, with what it sets up, what else changes, its rules and the 90-day line; Create while it waits.
function PlanCard({ plan, chatId }: { plan: PlanView; chatId: string }) {
  const waiting = plan.status === "waiting";
  const blocked = plan.restructures.length > 0;
  // As Bike 1 names it: "Create Supplier bills and the 3 changes" when what exists changes too.
  const n = plan.alsoChanges.length;
  const createLabel = n ? `Create ${plan.name} and the ${n === 1 ? "change" : `${n} changes`}` : `Create ${plan.name}`;
  return (
    <div class="flex flex-col gap-3">
      <p class="m-0">{bold(plan.lead)}</p>
      {plan.brief ? <p class="m-0 text-nav">{bold(plan.brief)}</p> : null}
      <div class="rounded-[10px] border border-line bg-white">
        <div class="flex items-center gap-2.5 border-b border-line px-3 py-2.5">
          <Icon name={plan.icon} />
          <span class="flex-1 font-semibold">{plan.name}</span>
          <span class="text-[13.5px] text-muted">{plan.latest > 1 ? `v${plan.version} of ${plan.latest} · ` : ""}{plan.summary}</span>
        </div>
        {plan.sections.map((s) => (
          <div class="border-b border-line px-3 py-2 text-[14.5px] last:border-b-0">
            <div class="font-medium">{s.heading}</div>
            {s.lines.map((l) => (
              <div class={cn(s.muted && "text-muted")}>{l}</div>
            ))}
          </div>
        ))}
      </div>
      {plan.alsoChanges.length ? (
        <div class="text-[14.5px]">
          <div>
            <b class="font-semibold">Also changes.</b> To work, it needs {n} {n === 1 ? "change" : "changes"} in what you already have:
          </div>
          {plan.alsoChanges.map((a) => (
            <div>
              {a.capability}: {bold(a.change)} <span class="text-muted">{a.reason}</span>
            </div>
          ))}
        </div>
      ) : null}
      {plan.moves.map((m) => (
        <MoveBlock move={m} />
      ))}
      {plan.restructures.map((r) => (
        <div class="rounded-[10px] border border-line bg-page px-3 py-2 text-[14.5px]">
          {r.capability}: {bold(r.change)} <span class="text-muted">{r.reason}</span>
        </div>
      ))}
      {plan.rules.length ? (
        <div class="text-[14.5px]">
          <div class="font-medium">Rules{plan.rulesFrom ? `, from ${plan.rulesFrom}` : ""}</div>
          {plan.rules.map((r) => (
            <div>
              {r.when}, {r.then}
            </div>
          ))}
        </div>
      ) : null}
      {plan.leftOut ? <p class="m-0 text-[14.5px] text-muted">{plan.leftOut}</p> : null}
      <p class="m-0 text-[14.5px] text-muted">{plan.preview}</p>
      {plan.import ? <ImportCard file={plan.import} /> : null}
      {waiting ? (
        <form method="post" action="/home/chat/create" class="flex gap-2">
          <input type="hidden" name="chat" value={chatId} />
          <input type="hidden" name="plan" value={plan.id} />
          {blocked ? (
            <button type="submit" name="label" value="Go ahead without it" class={PRIMARY}>Go ahead without it</button>
          ) : plan.import ? (
            <button type="submit" name="label" value={`Create and import ${plural(plan.import.rows, plan.rows.one, plan.rows.many)}`} class={PRIMARY}>
              Create and import {plural(plan.import.rows, plan.rows.one, plan.rows.many)}
            </button>
          ) : (
            <button type="submit" name="label" value={createLabel} class={PRIMARY}>{createLabel}</button>
          )}
        </form>
      ) : null}
    </div>
  );
}

// 5l (M27): what a data move does to today's rows, from the kernel: the callout, then the rows (Bike 1's move-block).
function MoveBlock({ move }: { move: PlanView["moves"][number] }) {
  return (
    <>
      <div class={cn("rounded-[10px] border px-3.5 py-3 text-[15.5px] leading-[1.55]", move.ok ? "border-[#BFDBFE] bg-[#EFF6FF]" : "border-[#FDE68A] bg-[#FFFBEB]")}>{bold(move.lead)}</div>
      <table class="w-full border-collapse text-[14.5px]">
        <thead>
          <tr>
            {move.head.map((h) => (
              <th class="border-b border-line py-1.5 pr-3 text-left font-semibold">{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {move.rows.map((r) => (
            <tr>
              {r.map((c) => (
                <td class="border-b border-line py-1.5 pr-3 align-top">{c}</td>
              ))}
            </tr>
          ))}
          {move.more ? (
            <tr>
              <td class="py-1.5 pr-3 text-muted" colspan={move.head.length}>
                {move.more}
              </td>
            </tr>
          ) : null}
        </tbody>
      </table>
      {move.after ? <div>{move.after}</div> : null}
    </>
  );
}

// 5g: the file checked against the planned sheet: where each column goes, and the rows that need a check.
// lead: the line above it in a plan's reply (Bike 1's import-reply), "I checked contracts.csv. When you create …".
function ImportCard({ file, lead }: { file: NonNullable<PlanView["import"]>; lead?: string }) {
  return (
    <>
      {lead ? <div>{lead}</div> : null}
      <div class="rounded-[10px] border border-line bg-white text-[14.5px]">
        <div class="border-b border-line px-3 py-2 font-medium">
          {file.fileName} · {plural(file.rows, "row", "rows")} into {file.sheet}
        </div>
        {file.mapping.map((m) => (
          <div class="flex gap-2 border-b border-line px-3 py-1.5">
            <span class="w-1/3 truncate">{m.from}</span>
            <span class="w-1/3 truncate text-nav">{m.to}</span>
            <span class="w-1/3 truncate text-muted">{m.example}</span>
          </div>
        ))}
        {file.unmapped.length ? <div class="border-b border-line px-3 py-1.5 text-muted">Not imported: {file.unmapped.join(", ")}</div> : null}
        {file.checks.map((c) => (
          <div class="flex gap-2 border-b border-line px-3 py-1.5 last:border-b-0">
            <span class="w-1/4 truncate font-medium">{c.row}</span>
            <span class="flex-1">{c.issue}</span>
            <span class="text-nav">{c.action}</span>
          </div>
        ))}
      </div>
    </>
  );
}

// H1 · Update from a note: the changes grouped by app, each with a tick while the preview is the chat's latest and
// not yet applied, whose row it is when it isn't the person's own; then what Bike couldn't place, and its questions.
function UpdatesCard({ part, chatId, messageId, live }: { part: Extract<Part, { kind: "updates" }>; chatId: string; messageId: string; live: boolean }) {
  const open = live && !part.applied && part.lines.length > 0;
  const apps = [...new Set(part.lines.map((l) => l.app))];
  const n = part.lines.length;
  return (
    <div class="flex flex-col gap-3">
      {n ? (
        <form method="post" action="/home/chat/update" class="flex flex-col gap-3" x-data={`{ n: ${n} }`}>
          <input type="hidden" name="chat" value={chatId} />
          <input type="hidden" name="message" value={messageId} />
          <div class="rounded-[10px] border border-line bg-white text-[14.5px]">
            {apps.map((app) => (
              <div class="border-b border-line last:border-b-0">
                <div class="px-3 py-2 font-medium">{app}</div>
                {part.lines.map((l, i) =>
                  l.app === app ? (
                    <label class={cn("flex items-start gap-2.5 border-t border-line px-3 py-2", open && "cursor-pointer hover:bg-page")}>
                      {open ? <input type="checkbox" name="keep" value={String(i)} checked class="mt-1" {...{ "@change": "n += $el.checked ? 1 : -1" }} /> : null}
                      <span class="flex-1">
                        <b class="font-semibold">{l.title}</b> · {l.text}
                      </span>
                      {l.owner ? <span class="text-muted">{l.owner}’s</span> : null}
                    </label>
                  ) : null,
                )}
              </div>
            ))}
          </div>
          {open ? (
            <button type="submit" class={cn(PRIMARY, "self-start")} {...{ ":disabled": "!n", "x-text": "'Apply ' + n + (n === 1 ? ' change' : ' changes')" }}>
              Apply {plural(n, "change", "changes")}
            </button>
          ) : null}
        </form>
      ) : null}
      {part.couldNot.length ? (
        <div class="text-[14.5px]">
          <div class="font-medium">Couldn’t place</div>
          {part.couldNot.map((c) => (
            <div>
              {c.what} <span class="text-muted">{c.why}</span>
            </div>
          ))}
        </div>
      ) : null}
      {part.questions.length ? (
        <div class="text-[14.5px]">
          <div class="font-medium">Questions</div>
          {part.questions.map((q) => (
            <div>{q}</div>
          ))}
        </div>
      ) : null}
    </div>
  );
}

function Parts({ parts, view, messageId }: { parts: Part[]; view: ChatView; messageId: string }) {
  return (
    <>
      {parts.map((p) => {
        switch (p.kind) {
          case "status":
            return <Status part={p} />;
          case "plan":
            return view.plans[p.planId] ? <PlanCard plan={view.plans[p.planId]!} chatId={view.id} /> : null;
          case "import": {
            const plan = Object.values(view.plans).find((x) => x.id === p.planId);
            return plan?.import ? <ImportCard file={plan.import} lead={`I checked ${plan.import.fileName}. When you create ${plan.name}, I’ll import its ${plural(plan.import.rows, "row", "rows")} like this:`} /> : null;
          }
          case "import_rows":
            return (
              <div class="flex flex-col gap-2">
                <ImportCard file={p.draft} />
                <form method="post" action="/home/chat/import" class="flex flex-wrap gap-2">
                  <input type="hidden" name="chat" value={view.id} />
                  <input type="hidden" name="message" value={messageId} />
                  {(p.draft.found ?? []).flatMap((f) =>
                    f.values.map((v) => (
                      <button type="submit" formaction="/home/chat/choices" name="column" value={f.column} class={BUTTON}>
                        Add “{v}” to {f.column}
                      </button>
                    )),
                  )}
                  <button type="submit" name="label" value={`Import ${plural(p.draft.rows, p.rows.one, p.rows.many)}`} class={PRIMARY}>
                    Import {plural(p.draft.rows, p.rows.one, p.rows.many)}
                  </button>
                </form>
              </div>
            );
          case "file":
            return (
              <div class="inline-flex items-center gap-2 self-start rounded-[8px] border border-line bg-white px-2.5 py-1.5 text-[14.5px]">
                <Icon name="file-text" size={16} />
                <span>{p.name}</span>
                <span class="text-muted">{p.detail}</span>
              </div>
            );
          case "buttons":
            return (
              <form method="post" action="/home/chat/act" class="flex flex-wrap gap-2">
                <input type="hidden" name="chat" value={view.id} />
                {p.buttons.map((b) => (
                  <button type="submit" name="act" value={`${b.action}|${b.label}`} class={b.primary ? PRIMARY : BUTTON}>
                    {b.label}
                  </button>
                ))}
              </form>
            );
          case "link":
            return (
              <a href={p.href} class={cn("self-start", p.outline ? BUTTON : PRIMARY)}>
                {p.label}
              </a>
            );
          case "note":
            return (
              <div class="rounded-[10px] border border-line bg-page px-3 py-2 text-[14.5px]">
                <div class="font-medium">{p.title}</div>
                <div>{p.text}</div>
              </div>
            );
          case "table":
            return (
              <table class="w-full text-[14.5px]">
                <thead>
                  <tr>{p.columns.map((c) => <th class="border-b border-line px-2 py-1 text-left font-medium text-muted">{c}</th>)}</tr>
                </thead>
                <tbody>
                  {p.rows.map((r) => (
                    <tr>{r.map((c) => <td class="border-b border-line px-2 py-1">{c}</td>)}</tr>
                  ))}
                </tbody>
              </table>
            );
          case "updates":
            return <UpdatesCard part={p} chatId={view.id} messageId={messageId} live={view.messages.findLast((m) => m.parts.some((x) => x.kind === "updates"))?.id === messageId} />;
          case "heading":
            return <div class="font-semibold">{p.text}</div>;
          case "text":
            return <div class={cn("whitespace-pre-wrap", p.muted && "text-muted")}>{bold(p.text)}</div>;
          case "collapsed":
            return <div class="text-muted">{p.text}</div>;
          // A report in a report chat (11c–12d), drawn by the report part.
          case "report":
            return view.reports?.[p.reportId] ? <ReportReply report={view.reports[p.reportId] as ReportView} {...(p.brief ? { brief: true } : {})} /> : null;
          default:
            return null;
        }
      })}
    </>
  );
}

// What the box under a chat asks for, by what the chat is doing (Bike 1's chat-view). The messages carry it, so the box
// follows the chat while it is polled.
export function placeholderOf(view: ChatView): string {
  const creating = view.messages.some((m) => m.status === "working" && m.parts.some((p) => p.kind === "status" && p.head === "Part"));
  if (creating) return "You can keep chatting while this finishes…";
  if (view.kind === "build" || Object.values(view.plans).some((p) => p.status === "waiting")) return "Reply to change the plan…";
  if (view.kind === "report" && !view.working) return "Ask about your data, or change this report…";
  if (view.kind === "update" && !view.working) return "Answer Bike, or add to your note…";
  return view.working ? "You can type while I work…" : "Ask about your data, or describe what you need…";
}

// The messages, and while a reply works, the poll that redraws them.
export function ChatMessages({ view }: { view: ChatView & { reports?: Record<string, unknown> } }) {
  return (
    <div id="chat-messages" class="flex flex-col gap-4" data-placeholder={placeholderOf(view)} {...(view.working ? { "hx-get": `/home/chat/view?chat=${view.id}`, "hx-trigger": "every 1s", "hx-swap": "outerHTML" } : {})}>
      {view.messages.map((m) => (
        <>
          {view.dates[m.id] ? <div class="text-center text-[13.5px] text-muted">{view.dates[m.id]}</div> : null}
          {m.from === "person" ? (
            <div class="ml-auto flex max-w-[80%] flex-col items-end gap-2">
              {m.text ? <div class="rounded-[12px] bg-fill px-3.5 py-2 text-base whitespace-pre-wrap">{m.text}</div> : null}
              <Parts parts={m.parts} view={view} messageId={m.id} />
            </div>
          ) : (
            <div class="flex max-w-full flex-col gap-3 text-base">
              {m.text ? <div class="whitespace-pre-wrap">{bold(m.text)}</div> : null}
              <Parts parts={m.parts} view={view} messageId={m.id} />
              {(m.stale || m.status === "failed") && view.kind === "build" && m.parts.some((p) => p.kind === "status") ? (
                <>
                  <div class="text-[14.5px] text-muted">This stopped before it finished. The apps made so far are kept.</div>
                  <Parts parts={[{ kind: "buttons", buttons: [{ action: "build", label: "Build the rest", primary: true }] }]} view={view} messageId={m.id} />
                </>
              ) : m.stale ? (
                <div class="text-[14.5px] text-muted">This stopped before it finished. Send your message again to try again.</div>
              ) : null}
            </div>
          )}
        </>
      ))}
    </div>
  );
}
