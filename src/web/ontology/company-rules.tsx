// The Company rules tab on the Ontology page (Bike 1's components/ontology/company-rules-tab.tsx, 0.2 M14), built like
// Customize: the admin's chat on the left and the company's rules as plain text on the right. A message becomes a
// preview (where it applies, the last 90 days, warnings); nothing is live until Apply. While Bike works, the tab asks
// for itself again every second (HTMX), until the reply is done.
import type { JSX } from "hono/jsx/jsx-runtime";
import type { Part } from "../../kernel/chats.ts";
import type { CompanyDraftView, CompanyRulesView } from "../../chat/company-rules-view.ts";
import { Icon } from "../icons.tsx";
import { cn } from "../kit.tsx";

const STOPPED = "That stopped before it finished. Try again.";
const NO_MODEL = "Writing company rules needs an AI model, and this Bike has none yet.";
type Shown = CompanyRulesView["messages"][number];

function Table({ head, rows, widths = [] }: { head: string[]; rows: string[][]; widths?: (string | undefined)[] }) {
  return (
    <table class="w-full table-fixed border-collapse text-[15px] leading-[1.5]">
      <thead>
        <tr class="border-b border-line text-left">
          {head.map((h, i) => (
            <th class="py-2 pr-4 font-medium" {...(widths[i] ? { style: `width:${widths[i]}` } : {})}>
              {h}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr class="border-b border-line align-top">
            {r.map((cell) => (
              <td class="py-2 pr-4">{cell}</td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

const Paragraphs = ({ text }: { text: string }) => (
  <>
    {text
      .split(/\n{2,}/)
      .filter(Boolean)
      .map((p) => (
        <p class="m-0 whitespace-pre-wrap">{p}</p>
      ))}
  </>
);

function Warning({ text }: { text: string }) {
  return (
    <div class="flex items-start gap-2.5 rounded-[8px] border border-[#FDE68A] bg-[#FFFBEB] px-3.5 py-2.5 text-[15px] leading-[1.55] text-[#92400E]">
      <span class="inline-flex shrink-0 pt-[3px]">
        <Icon name="triangle-alert" size={16} strokeWidth={2} />
      </span>
      <span>{text}</span>
    </div>
  );
}

const STATE: Record<string, string> = { done: "Done", doing: "Doing", next: "Next", failed: "Didn't finish", waiting: "Waiting" };

// Bike's preview of a company rule, and Apply. Once applied or replaced it folds to one line.
function CompanyReply({ view, live, busy, chatId }: { view: CompanyDraftView; live: boolean; busy: boolean; chatId: string }) {
  const d = view.draft;
  if (view.state !== "waiting" || !live)
    return (
      <div class="text-base text-muted">
        {d.collapsed.lead} … <b class="font-medium text-ink">{d.collapsed.tail}</b>
      </div>
    );
  const n = d.preview.rows.length;
  return (
    <div class="flex flex-col gap-2.5 text-base leading-[1.6]">
      <Paragraphs text={d.reply} />
      {d.change === "remove" ? (
        <Table head={["Rule", "Stops in"]} rows={[[d.text, "Every app it applies to"]]} />
      ) : (
        <>
          {d.when && d.then ? <Table head={["When", "Then"]} rows={[[d.when, d.then]]} /> : null}
          <Table head={["Applies to", "When it applies"]} widths={[undefined, "260px"]} rows={d.appliesTo.map((a) => [a.where, a.when])} />
          <div>{n ? `On your last 90 days it would have run ${n} ${n === 1 ? "time" : "times"}:` : "On your last 90 days it wouldn't have run."}</div>
          {n ? <Table head={["Row", "Where", "When"]} widths={[undefined, undefined, "120px"]} rows={d.preview.rows.map((r) => [r.title, r.where, r.on])} /> : null}
        </>
      )}
      {d.warnings.map((w) => (
        <Warning text={w} />
      ))}
      <div class="flex gap-2">
        <form method="post" action={`/ontology/rules/apply?chat=${chatId}&plan=${view.id}`}>
          <button type="submit" disabled={busy} class="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-[6px] bg-primary px-4 text-[15px] font-medium text-white hover:bg-primary-hover disabled:cursor-default disabled:opacity-60">
            <Icon name="check" size={14} strokeWidth={2.2} />
            {d.button}
          </button>
        </form>
        <button type="button" disabled={busy} class="inline-flex h-9 cursor-pointer items-center rounded-[6px] border border-line px-3.5 text-[15px] hover:bg-fill" {...{ "@click": "document.getElementById('say').focus()" }}>
          Change something
        </button>
      </div>
    </div>
  );
}

function StatusPart({ part, working }: { part: Extract<Part, { kind: "status" }>; working: boolean }) {
  return (
    <div class="flex flex-col gap-2.5">
      <table class="w-full border-collapse text-[15px] leading-[1.5]">
        <thead>
          <tr class="border-b border-line text-left">
            <th class="py-2 pr-4 font-medium">{part.head}</th>
            <th class="w-[110px] py-2 pr-4 font-medium">Status</th>
          </tr>
        </thead>
        <tbody>
          {part.rows.map((r) => (
            <tr class="border-b border-line align-top">
              <td class="py-2 pr-4">{r.label}</td>
              <td class="py-2 pr-4">
                <span class={cn("inline-flex items-center gap-1.5", r.state === "done" ? "text-[#18794E]" : r.state === "failed" ? "text-danger" : "text-muted")}>
                  <Icon name={r.state === "done" ? "check" : r.state === "failed" ? "x" : r.state === "doing" ? "loader" : "circle"} size={14} />
                  {STATE[r.state]}
                </span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {part.note && working ? <span class="text-[15px] text-muted">{part.note}</span> : null}
    </div>
  );
}

function Bike({ m, live, view, busy }: { m: Shown; live: boolean; view: CompanyRulesView; busy: boolean }) {
  const failed = m.status === "failed" || m.stale;
  if (m.status === "working" && !m.parts.length && !m.stale)
    return (
      <span role="status" aria-label="Working" class="inline-flex size-4 self-start text-primary-text">
        <Icon name="loader" size={16} strokeWidth={2} class="animate-spin" />
      </span>
    );
  return (
    <div class="flex flex-col gap-2.5 text-base leading-[1.6]">
      {m.text && !(failed && !m.parts.length) ? <Paragraphs text={m.text} /> : null}
      {m.parts.map((p): JSX.Element | null => {
        switch (p.kind) {
          case "company": {
            const d = view.drafts[p.planId];
            return d && view.chatId ? <CompanyReply view={d} live={live} busy={busy} chatId={view.chatId} /> : null;
          }
          case "status":
            return <StatusPart part={p} working={m.status === "working"} />;
          case "text":
            return <div class={cn(p.muted && "text-[15px] text-muted")}>{p.text}</div>;
          case "buttons":
            return (
              <div class="flex flex-col items-start gap-2">
                {p.buttons.map((b) => (
                  <form method="post" action="/ontology/rules/say">
                    <input type="hidden" name="text" value={b.label} />
                    <button type="submit" disabled={!live || busy} class="inline-flex h-9 cursor-pointer items-center rounded-[6px] border border-line px-3.5 text-left text-[15px] hover:bg-fill disabled:cursor-default disabled:opacity-60">
                      {b.label}
                    </button>
                  </form>
                ))}
              </div>
            );
          default:
            return null;
        }
      })}
      {failed && !m.parts.length ? <Paragraphs text={m.stale ? STOPPED : m.text} /> : null}
    </div>
  );
}

function Panel({ view }: { view: CompanyRulesView }) {
  return (
    <aside class="flex w-[560px] shrink-0 flex-col overflow-hidden border-l border-line bg-white" aria-label="Company rules">
      <div class="flex h-12 shrink-0 items-center gap-2.5 border-b border-line px-6">
        <span class="flex-1 text-[15px] font-semibold">How {view.company} works across apps</span>
        <span class="text-[13.5px] text-muted">{view.panel.line}</span>
      </div>
      <div class="min-h-0 flex-1 overflow-auto px-6 pt-1.5 pb-6 text-[15.5px] leading-[1.75] text-nav">
        {view.panel.rules.length ? (
          <section>
            <div class="pt-3 font-semibold text-ink">Company rules</div>
            {view.panel.rules.map((r) => (
              <div class={cn("-mx-2 mt-1 rounded-[6px] px-2 py-1", r.marked && "bg-primary-light")}>
                <div class="text-ink">{r.text}</div>
                <div class="text-[14.5px] text-muted">Applies to: {r.appliesTo}</div>
              </div>
            ))}
          </section>
        ) : (
          <div class="pt-3 text-muted">A company rule applies across apps: say it once, and Bike adds it wherever it fits. Each app's Customize text lists the ones that apply to it.</div>
        )}
      </div>
    </aside>
  );
}

// The tab's body; drawn again every second while Bike works. error: a refusal from the last message or Apply.
export function CompanyRulesTab({ view, model, error }: { view: CompanyRulesView; model: boolean; error?: string | null }) {
  const busy = view.working;
  const waiting = Object.values(view.drafts).some((d) => d.state === "waiting");
  const last = view.messages.at(-1);
  const asked = last?.from === "bike" && last.parts.some((p) => p.kind === "buttons");
  const placeholder = view.applying ? "You can keep typing while this finishes…" : waiting ? "Reply to change the preview…" : asked ? "Reply…" : "Describe a rule for the whole company…";
  return (
    <div id="company-rules" class="flex min-h-0 flex-1" {...(view.working ? { "hx-get": "/ontology/rules/tab", "hx-trigger": "every 1s", "hx-swap": "outerHTML" } : {})}>
      <section class="flex min-w-0 flex-1 flex-col" aria-label="Company rules chat">
        <div class="min-h-0 flex-1 overflow-auto px-6 pt-6" x-data x-init="$el.scrollTop = $el.scrollHeight">
          <div class="mx-auto flex max-w-[600px] flex-col gap-[18px] pb-6">
            {view.messages.length === 0 ? (
              <div class="flex flex-col items-center gap-3.5 pt-[120px] text-center">
                <span class="text-xl font-semibold">What should every app follow?</span>
                {model ? (
                  <span class="max-w-[460px] text-base leading-[1.55] text-muted">Describe a policy for the whole company in your own words. Bike shows where it applies and what it would have done before anything is live.</span>
                ) : (
                  <span class="max-w-[460px] text-base leading-[1.55] text-muted">{NO_MODEL}</span>
                )}
                {model ? (
                  <div class="mt-1.5 flex flex-wrap justify-center gap-2">
                    {view.chips.map((chip) => (
                      <form method="post" action="/ontology/rules/say">
                        <input type="hidden" name="text" value={chip} />
                        <button type="submit" class="inline-flex h-[30px] cursor-pointer items-center rounded-full border border-line bg-white px-3 text-[15px] text-icon hover:bg-page">
                          {chip}
                        </button>
                      </form>
                    ))}
                  </div>
                ) : null}
              </div>
            ) : null}
            {view.messages.map((m, i) => (
              <>
                {view.dates[m.id] ? <div class="text-center text-[13.5px] text-muted">{view.dates[m.id]}</div> : null}
                {m.from === "person" ? (
                  <div class="flex justify-end">
                    <div class="max-w-[80%] rounded-[12px] bg-fill px-3.5 py-2.5 text-base leading-[1.55] whitespace-pre-wrap">{m.text}</div>
                  </div>
                ) : (
                  <Bike m={m} live={i === view.messages.length - 1} view={view} busy={busy} />
                )}
              </>
            ))}
            {error ? (
              <div role="alert" class="text-[15px] text-danger">
                {error}
              </div>
            ) : null}
          </div>
        </div>
        {model ? (
          <form method="post" action="/ontology/rules/say" class="mx-6 mt-3 mb-[18px] flex items-end gap-2.5 rounded-[12px] border border-line px-3.5 py-3 shadow-[0_1px_2px_rgba(0,0,0,.05)] focus-within:border-primary-border">
            <textarea
              id="say"
              name="text"
              rows={1}
              required
              aria-label="Message"
              placeholder={placeholder}
              class="field-sizing-content max-h-48 min-h-[30px] flex-1 resize-none bg-transparent py-1 text-base outline-none placeholder:text-muted"
              {...{ "@keydown.enter": "if (!$event.shiftKey && !$event.isComposing) { $event.preventDefault(); $el.value.trim() && $el.form.requestSubmit() }" }}
              x-data
            />
            <button type="submit" aria-label="Send" disabled={busy} class="inline-flex size-[30px] cursor-pointer items-center justify-center rounded-[8px] bg-primary text-white disabled:cursor-default">
              <Icon name="arrow-up" size={16} strokeWidth={2} />
            </button>
          </form>
        ) : view.messages.length ? (
          <div class="px-6 pt-3 pb-[18px] text-[15px] text-muted">{NO_MODEL}</div>
        ) : null}
      </section>
      <Panel view={view} />
    </div>
  );
}
