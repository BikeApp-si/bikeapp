// An app's Customize tab (screens 6b–6j, admins only): the app's chat on the left and how the app works on the right,
// pictured and as plain text. A change waits in the chat as a preview: what changes and where, the data it moves,
// what today's rows say, then Apply or Change something. Nothing is live until Apply, which the kernel runs as one
// change set; the panel then reads the new version. Bike's answers to what an admin writes are the AI paths' (F16,
// src/chat/customize.ts): a preview, a question with choices, a guide answer or advice, each checked by the kernel.
import type { CapabilityFile } from "../../appfile/file.ts";
import { applyFromChat, sendCustomize, VIAS, type CustomizeDraft, type Via } from "../../chat/customize.ts";
import { suggestionsFor } from "../../chat/customize-suggestions.ts";
import { readChat, statusHead, type Message, type Part } from "../../kernel/chats.ts";
import { companyRules } from "../../kernel/company-rules.ts";
import { previewCustomize, type Preview } from "../../kernel/customize/apply.ts";
import { impactText } from "../../kernel/customize/impact.ts";
import { moveView, type MoveView } from "../../kernel/customize/move-view.ts";
import { renderCapabilityPicture } from "../../kernel/customize/picture.ts";
import { customizeChat, plansOf, type WaitingPlan } from "../../kernel/customize/propose.ts";
import { renderCapabilityText, versionLine, type TextCtx } from "../../kernel/customize/text.ts";
import { refusal } from "../../kernel/customize/words.ts";
import { dayIn } from "../../lib/format.ts";
import { schemaFor } from "../../tables/apply.ts";
import { q } from "../../tables/ddl.ts";
import type { JSX } from "hono/jsx/jsx-runtime";
import { HowItWorks } from "../customize/panel.tsx";
import { Icon } from "../icons.tsx";
import { cn, Shell, TopBar } from "../kit.tsx";
import { company, person, type Ctx, type Deps, type RouteDef } from "../routes.ts";
import { shellFor } from "./frame.tsx";

const PAGE = "/a/:app/customize";
export { CHECK_PART, NOTHING_YET } from "../../chat/customize.ts";

// Data | Customize on a grey track, in the app's top bar, for admins.
export function AppTabs({ base, on }: { base: string; on: "data" | "customize" }) {
  const tab = (active: boolean) => cn("inline-flex h-7 items-center gap-1.5 rounded-[6px] px-2.5 text-[14.5px]", active ? "bg-white font-medium text-ink shadow-[0_1px_2px_rgba(15,23,43,.08)]" : "text-muted hover:text-ink");
  return (
    <nav aria-label="Data or Customize" class="inline-flex h-8 items-center gap-0.5 rounded-[8px] bg-fill p-0.5">
      <a href={base} class={tab(on === "data")} {...(on === "data" ? { "aria-current": "page" } : {})}>
        <Icon name="table" size={15} />
        Data
      </a>
      <a href={`${base}/customize`} class={tab(on === "customize")} {...(on === "customize" ? { "aria-current": "page" } : {})}>
        <CustomizeIcon />
        Customize
      </a>
    </nav>
  );
}

// Three squares in an L with a fourth set apart (ui.md).
function CustomizeIcon() {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d="M3 10a1 1 0 0 1 1-1h5v6H3z" />
      <path d="M3 15h6v6H4a1 1 0 0 1-1-1z" />
      <path d="M9 15h6v5a1 1 0 0 1-1 1H9z" />
      <rect width="7" height="7" x="14" y="3" rx="1.5" />
    </svg>
  );
}

type AppRow = { id: string; key: string; version: number; file: CapabilityFile; at: Date; by: string | null };

async function readApps(c: Ctx, d: Deps): Promise<{ apps: AppRow[]; people: Map<string, string> }> {
  const S = q(schemaFor(company(c).address));
  const apps = await d.sql.unsafe<AppRow[]>(`select a.id, a.key, a.version, v.file, v.created_at as at, v.created_by as by from ${S}.apps a join ${S}.app_versions v on v.app = a.id and v.version = a.version where a.removed_at is null order by a.position`);
  const people = new Map((await d.sql.unsafe<{ id: string; name: string }[]>(`select id, name from ${S}.people`)).map((p) => [p.id, p.name]));
  return { apps: [...apps], people };
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const applyLabel = (p: Preview, n: number, button?: string) => button ?? p.moves.map((m) => moveView(m).button).find(Boolean) ?? `Apply ${plural(n, "change", "changes")}`;

// ---- Drawing ----

function Table({ head, rows }: { head: string[]; rows: (string | JSX.Element)[][] }) {
  return (
    <table class="w-full border-collapse text-[15px] leading-[1.5]">
      <thead>
        <tr class="border-b border-line text-left">
          {head.map((h) => (
            <th class="py-2 pr-4 font-medium">{h}</th>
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

// **bold** lead sentences, as the kernel's words write them.
function Rich({ text }: { text: string }) {
  return <>{text.split(/(\*\*[^*]+\*\*)/).map((p) => (p.startsWith("**") ? <b class="font-semibold">{p.slice(2, -2)}</b> : p))}</>;
}

function MoveBlock({ move }: { move: MoveView }) {
  return (
    <>
      <div class={cn("flex gap-2.5 rounded-[10px] border px-3.5 py-3 text-[15.5px] leading-[1.55]", move.ok ? "border-primary-border bg-primary-light" : "border-[#FDE68A] bg-[#FFFBEB]")}>
        <span class={cn("inline-flex pt-[3px]", move.ok ? "text-primary-text" : "text-[#B45309]")}>
          <Icon name={move.ok ? "info" : "triangle-alert"} size={16} />
        </span>
        <span>
          <Rich text={move.lead} />
        </span>
      </div>
      <Table head={move.head} rows={[...move.rows, ...(move.more ? [[<span class="text-muted">{move.more}</span>]] : [])]} />
      {move.after ? <span>{move.after}</span> : null}
    </>
  );
}

// 6c: Bike's preview of a waiting change; once applied or replaced, one quiet line.
function ChangeReply({ plan, preview, base }: { plan: WaitingPlan; preview: Preview | null; base: string }) {
  const d = plan.draft;
  // Once applied or replaced it folds to one line, as Bike 1's 6d and 6i: the reply's lead … what it changed.
  if (plan.status !== "waiting" || !preview) {
    const folded = (d as Partial<CustomizeDraft>).collapsed;
    if (!folded) return <div class="text-base text-muted">{plan.status === "created" ? `Applied: ${d.title}.` : `${d.title}: replaced by a newer preview.`}</div>;
    return (
      <div class="text-base text-muted">
        {folded.lead} … <b class="font-medium text-ink">{folded.tail}</b>
      </div>
    );
  }
  const views = preview.moves.map(moveView);
  const stuck = views.find((m) => !m.ok);
  return (
    <div class="flex flex-col gap-2.5 text-base leading-[1.6]" data-change={plan.id}>
      <p class="m-0">{d.reply}</p>
      {stuck ? (
        <MoveBlock move={stuck} />
      ) : (
        <>
          <Table head={["Change", "Where"]} rows={d.words.map((w) => [w.explain, w.where])} />
          <DraftExtras draft={d as Partial<CustomizeDraft>} />
          {views.map((m) => (
            <MoveBlock move={m} />
          ))}
          {/* What it does to today's rows (N1), with who sees what differently, as one paragraph. */}
          {preview.impact ? (
            impactText(preview.impact) ? (
              <p class="m-0">
                <Rich text={impactText(preview.impact)} />
              </p>
            ) : null
          ) : (
            preview.access.map((line) => <p class="m-0">{line}</p>)
          )}
          {preview.problems.length ? (
            <div role="alert" class="rounded-[10px] border border-[#FDE68A] bg-[#FFFBEB] px-3.5 py-3 text-[15.5px]">
              {refusal(preview.problems)}
            </div>
          ) : (
            <div class="flex gap-2">
              <form method="post" action={`${base}/customize/apply?plan=${plan.id}`}>
                <button type="submit" class="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-[6px] bg-primary px-4 text-[15px] font-medium text-white hover:bg-primary-hover">
                  <Icon name="check" size={14} strokeWidth={2.2} />
                  {applyLabel(preview, d.words.length, (d as Partial<CustomizeDraft>).button)}
                </button>
              </form>
              <button type="button" class="inline-flex h-9 cursor-pointer items-center rounded-[6px] border border-line px-3.5 text-[15px] hover:bg-fill" {...{ "@click": "document.getElementById('say').focus()" }}>
                Change something
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}

const STATE: Record<string, string> = { done: "Done", doing: "Doing", next: "Next", failed: "Didn't finish", waiting: "Waiting" };
function StatusPart({ part }: { part: Extract<Part, { kind: "status" }> }) {
  return (
    <div class="flex flex-col gap-1.5">
      <Table
        head={[statusHead(part.head), "Status"]}
        rows={part.rows.map((r) => [
          r.label,
          <span class={cn("inline-flex items-center gap-1.5", r.state === "done" ? "text-[#18794E]" : r.state === "failed" ? "text-danger" : "text-muted")}>
            <Icon name={r.state === "done" ? "check" : r.state === "failed" ? "x" : "circle"} size={14} />
            {STATE[r.state]}
          </span>,
        ])}
      />
      {part.note ? <span class="text-[14.5px] text-muted">{part.note}</span> : null}
    </div>
  );
}

function BikeMessage({ m, plans, previews, base }: { m: Message; plans: WaitingPlan[]; previews: Map<string, Preview>; base: string }) {
  const change = m.parts.find((p) => p.kind === "change");
  if (change) {
    const plan = plans.find((p) => p.id === change.planId);
    return plan ? <ChangeReply plan={plan} preview={previews.get(plan.id) ?? null} base={base} /> : null;
  }
  return (
    <div class="flex flex-col gap-2.5 text-base leading-[1.6]">
      {m.text ? <p class="m-0 whitespace-pre-wrap">{m.text}</p> : null}
      {m.parts.map((p) => (p.kind === "status" ? <StatusPart part={p} /> : p.kind === "text" ? <p class={cn("m-0", p.muted && "text-muted")}>{p.text}</p> : <AnswerPart part={p} base={base} />))}
    </div>
  );
}

function Chat({ appName, messages, plans, previews, base, typed, chips }: { appName: string; messages: Message[]; plans: WaitingPlan[]; previews: Map<string, Preview>; base: string; typed: string; chips: string[] }) {
  const waiting = plans.some((p) => p.status === "waiting");
  // Bike asked back with choices (6l): the box says Reply.
  const last = messages.at(-1);
  const asked = last?.from === "bike" && last.parts.some((p) => p.kind === "buttons");
  return (
    <section class="flex min-w-0 flex-1 flex-col" aria-label={`${appName}'s chat`}>
      <div class="min-h-0 flex-1 overflow-y-auto">
        {messages.length ? (
          <div class="mx-auto flex w-[640px] max-w-full flex-col gap-4 px-6 py-6">
            {messages.map((m) => (m.from === "person" ? <div class="ml-auto max-w-[85%] rounded-[12px] bg-fill px-3.5 py-2 text-base whitespace-pre-wrap">{m.text}</div> : <BikeMessage m={m} plans={plans} previews={previews} base={base} />))}
          </div>
        ) : (
          <div class="flex h-full flex-col items-center justify-center gap-2 px-6 text-center">
            <h2 class="m-0 text-[20px] font-semibold">What should change in {appName}?</h2>
            <p class="m-0 max-w-[440px] text-base text-muted">Describe it in your own words. Bike shows how it will read on the right before anything is live.</p>
          </div>
        )}
      </div>
      {chips.length && !messages.some((m) => m.status === "working") ? (
        <div class="mx-auto flex w-[640px] max-w-[calc(100%-48px)] flex-wrap gap-2 pb-2">
          {chips.map((t) => (
            <SayButton base={base} text={t} via="plan" label={t} />
          ))}
        </div>
      ) : null}
      <form method="post" action={`${base}/customize/say`} class="mx-auto mb-5 flex w-[640px] max-w-[calc(100%-48px)] items-end gap-2 rounded-[12px] border border-line bg-white p-2.5 shadow-[0_2px_8px_rgba(15,23,43,.06)] focus-within:border-primary-border">
        <textarea
          id="say"
          name="text"
          rows={1}
          required
          aria-label={`Tell Bike what to change in ${appName}`}
          placeholder={waiting ? "Reply to change the preview…" : asked ? "Reply…" : "Tell Bike what to change…"}
          class="field-sizing-content max-h-48 min-h-9 flex-1 resize-none bg-transparent px-1.5 py-1.5 text-base outline-none placeholder:text-muted"
          x-data
          {...{ "@keydown.enter": "if (!$event.shiftKey && !$event.isComposing) { $event.preventDefault(); $el.value.trim() && $el.form.requestSubmit() }", "x-init": typed ? "$el.focus(); $el.setSelectionRange($el.value.length, $el.value.length)" : "" }}
        >
          {typed}
        </textarea>
        <button type="submit" aria-label="Send" class="inline-flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-[8px] bg-primary text-white hover:bg-primary-hover">
          <Icon name="arrow-up" size={16} />
        </button>
      </form>
    </section>
  );
}

// ---- Routes ----

export const customizeRoutes: RouteDef[] = [
  {
    method: "get",
    path: PAGE,
    access: "admin",
    handle: async (c, d) => {
      const shell = await shellFor(c, d);
      const key = c.req.param("app")!;
      const { apps, people } = await readApps(c, d);
      const app = apps.find((a) => a.key === key);
      if (!app) return c.notFound();
      const co = company(c);
      const w = { company: co.address, person: person(c).id, now: d.now() };
      const chatId = await customizeChat(d.sql, w, app.id);
      const { messages } = chatId ? await readChat(d.sql, w, chatId) : { messages: [] as Message[] };
      const plans = chatId ? await plansOf(d.sql, w, chatId) : [];
      const previews = new Map<string, Preview>();
      const waiting = plans.find((p) => p.status === "waiting");
      const ctx = { company: co.address, person: w.person, way: "screen" as const, today: dayIn(d.now(), co.timeZone), now: d.now() };
      if (waiting) previews.set(waiting.id, await previewCustomize(d.sql, ctx, app.id, waiting.draft.changes, waiting.draft.words.map((x) => x.explain)));
      const preview = waiting ? previews.get(waiting.id)! : null;
      const files = new Map(apps.map((a) => [a.id, a.file] as const));
      const file = preview && !preview.problems.length ? preview.after : app.file;
      if (preview && !preview.problems.length) files.set(app.id, file);
      // The company rules with a part here, listed read-only (Bike 1's M14: changed in Ontology › Company rules).
      const { rules } = await companyRules(d.sql, co.address, w.person);
      const tctx: TextCtx = { capId: app.id, files, personName: (id) => people.get(id), viewerId: null, company: rules };
      const by = app.by ? (people.get(app.by)?.split(" ")[0] ?? null) : null;
      const line = preview && !preview.problems.length ? versionLine({ version: preview.version, at: d.now(), by: null }, d.now(), co.timeZone, "preview") : versionLine({ version: app.version, at: new Date(app.at), by }, d.now(), co.timeZone);
      const base = `/a/${key}`;
      const color = shell.apps.find((a) => a.id === key)?.color ?? "currentColor";
      return c.html(
        <Shell shell={shell} title={`${app.file.name} · Customize`}>
          <TopBar title={app.file.name} icon={<Icon name={app.file.icon} color={color} />}>
            <AppTabs base={base} on="customize" />
          </TopBar>
          <div class="flex min-h-0 flex-1">
            <Chat appName={app.file.name} messages={messages} plans={plans} previews={previews} base={base} typed={c.req.query("say") ?? ""} chips={await suggestionsFor(d.sql, co.address, w.person, app.id)} />
            <HowItWorks appName={app.file.name} versionLine={line} text={renderCapabilityText(file, tctx)} picture={renderCapabilityPicture(file, tctx, preview && !preview.problems.length ? app.file : null)} preview={!!(preview && !preview.problems.length)} highlight={guideSection(messages)} />
          </div>
        </Shell>,
      );
    },
  },
  {
    // What the admin writes, or a button they press: Bike answers (F16) with a preview, a question with choices, a
    // guide answer or advice. The answer is worked out before the page comes back.
    method: "post",
    path: `${PAGE}/say`,
    access: "admin",
    partOf: PAGE,
    handle: async (c, d) => {
      const key = c.req.param("app")!;
      const body = await c.req.parseBody();
      const text = String(body.text ?? "").trim();
      const via = (VIAS as readonly string[]).includes(String(body.via ?? "")) ? (String(body.via) as Via) : "typed";
      const { apps } = await readApps(c, d);
      const app = apps.find((a) => a.key === key);
      if (!app) return c.notFound();
      if (text) {
        const out = await sendCustomize(d.sql, { company: company(c).address, person: person(c).id, now: d.now() }, app.id, text, via);
        await out.work();
      }
      return c.redirect(`/a/${key}/customize`, 303);
    },
  },
  {
    // Apply (6d → 6e): the change as previewed, checked again and run as one change set; the reply lists each part.
    method: "post",
    path: `${PAGE}/apply`,
    access: "admin",
    partOf: PAGE,
    handle: async (c, d) => {
      const key = c.req.param("app")!;
      const w = { company: company(c).address, person: person(c).id, now: d.now() };
      const planId = c.req.query("plan") ?? "";
      const chatId = (await plansOfPlan(d, w, planId)) ?? "";
      const out = await applyFromChat(d.sql, w, chatId, planId);
      await out.work();
      return c.redirect(`/a/${key}/customize`, 303);
    },
  },
];

// The text on the right points at the part the latest answer explains (C2), until the chat moves on.
function guideSection(messages: Message[]): string | null {
  const last = messages.at(-1);
  const guide = last?.from === "bike" ? last.parts.find((p) => p.kind === "guide") : undefined;
  return guide?.kind === "guide" ? guide.section : null;
}

// The chat a waiting preview is in (the Apply form names only the preview).
async function plansOfPlan(d: Deps, w: { company: string; person: string }, planId: string): Promise<string | null> {
  if (!/^[0-9a-f-]{36}$/i.test(planId)) return null;
  const [p] = await d.sql.unsafe<{ chat: string }[]>(`select chat from ${q(schemaFor(w.company))}.plans where id = $1`, [planId]);
  return p?.chat ?? null;
}

// A button in Bike's reply that sends a message: a choice or a suggested request (straight to the planner), or the
// answer to "Do it or explain first?".
function SayButton({ base, text, via, label }: { base: string; text: string; via: string; label: string }) {
  return (
    <form method="post" action={`${base}/customize/say`}>
      <input type="hidden" name="text" value={text} />
      <input type="hidden" name="via" value={via} />
      <button type="submit" class="inline-flex min-h-8 cursor-pointer items-center rounded-[8px] border border-line bg-white px-3 py-1 text-left text-[14.5px] hover:bg-fill">
        {label}
      </button>
    </form>
  );
}

// The rest of a reply's parts: buttons, links, a table, a guide answer's marker, advice.
function AnswerPart({ part, base }: { part: Part; base: string }) {
  switch (part.kind) {
    case "buttons":
      return (
        <div class="flex flex-wrap gap-2">
          {part.buttons.map((b) => (
            <SayButton base={base} text={b.label} via={b.action} label={b.label} />
          ))}
        </div>
      );
    case "link":
      return (
        <a href={part.href} class="inline-flex h-8 w-fit items-center rounded-[6px] border border-line px-3 text-[14.5px] hover:bg-fill">
          {part.label}
        </a>
      );
    case "table":
      return <Table head={part.columns} rows={part.rows} />;
    case "guide":
      return <span class="text-[13.5px] text-muted">Explaining · nothing changed</span>;
    case "advice":
      return (
        <div class="flex flex-col gap-3">
          <span class="text-[13.5px] text-muted">Advice · nothing changed</span>
          {part.groups.map((g) => (
            <div class="flex flex-col gap-1.5">
              <h3 class="m-0 text-[15.5px] font-semibold">{g.title}</h3>
              {g.items.map((i) => (
                <div class="text-[15px]">
                  <b class="font-medium">{i.title}.</b> {i.why}
                  {i.fields.length ? <span class="text-muted"> {i.fields.join(", ")}.</span> : null}
                </div>
              ))}
            </div>
          ))}
          {part.start ? (
            <p class="m-0 border-t border-line pt-3">
              <b class="font-semibold">Where to start: </b>
              {part.start}
            </p>
          ) : null}
        </div>
      );
    default:
      return null;
  }
}

// What a preview shows besides its changes: a rule as When / Then with what it would have done (6f), and a renamed
// step's rows and the rules and connections that move with it (6h).
function DraftExtras({ draft }: { draft: Partial<CustomizeDraft> }) {
  const r = draft.rule;
  return (
    <>
      {r?.repeats ? (
        // M32 (m32-a): a repeating rule: when, the next date, the row it adds, and the dates it would have added.
        <>
          <Table head={["When", "Then"]} rows={[[r.when, r.then]]} />
          <p class="m-0">
            {r.repeats.next ? `Checked once a day; the next one is added on ${r.repeats.next}. Each one reads:` : "Its last date has passed, so it won't add any. Each one would read:"}
          </p>
          <Table head={r.repeats.columns} rows={[r.repeats.values.map((v) => v.text)]} />
          <p class="m-0">
            {r.repeats.past
              ? `On your last 90 days it would have added ${r.repeats.past} ${r.repeats.past === 1 ? r.rows.one : r.rows.many}: ${r.repeats.pastWords}. Nothing is added for those.`
              : "On your last 90 days it wouldn't have added any."}
          </p>
        </>
      ) : r ? (
        <>
          <Table head={["When", "Then"]} rows={[[r.when, r.then]]} />
          <p class="m-0">
            {r.daily ? `Checked once a day, once per ${r.rows.one}. ` : ""}
            {r.preview.rows.length ? `On your last 90 days it would have run ${r.preview.rows.length} ${r.preview.rows.length === 1 ? "time" : "times"}:` : "On your last 90 days it wouldn't have run."}
          </p>
          {r.preview.rows.length ? <Table head={r.preview.columns} rows={r.preview.rows} /> : null}
        </>
      ) : null}
      {(draft.renames ?? []).map((x) => {
        const uses = x.uses.filter((u) => u.kind !== "total");
        if (!uses.length) return null;
        const connections = uses.filter((u) => u.kind === "connection").length;
        const rules = uses.length - connections;
        const what = [connections ? `${connections} ${connections === 1 ? "connection" : "connections"}` : "", rules ? `${rules} ${rules === 1 ? "rule" : "rules"}` : ""].filter(Boolean).join(" and ");
        return (
          <div class="flex flex-col gap-2.5">
            <p class="m-0">
              <Rich text={`**This also affects ${what}** that start at ${x.from}. I've moved ${uses.length === 2 ? "both" : uses.length === 1 ? "it" : "them"} to ${x.to}; the text on the right shows the result:`} />
            </p>
            <Table head={[`Uses ${x.from}`, "Now starts at"]} rows={uses.map((u) => [`${u.kind === "connection" ? "Connection" : "Rule"}: ${u.text.replace(/\.$/, "")}`, x.to])} />
          </div>
        );
      })}
    </>
  );
}
