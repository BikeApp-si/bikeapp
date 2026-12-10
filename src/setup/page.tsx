// Setup 2b–2f on the company's own address (Bike 1's app/ws/[ws]/setup and components/setup), admins only: a start box
// per step (2b, 2d), then the conversation with what Bike read (2c, 2e), then the summary (2f). Plain forms that post
// and come back here; files go with the message. While Bike reads a message, the conversation asks for itself again
// every second (HTMX). 2f shows right after Finish setup; coming back later goes Home.
import type { Child } from "hono/jsx";
import type postgres from "postgres";
import { hasModel } from "../ai/settings.ts";
import { KernelError } from "../kernel/company.ts";
import { TEAM_TEMPLATE, TEAM_TEMPLATE_NAME } from "../lib/team-template.ts";
import { Icon } from "../web/icons.tsx";
import { BikeMark, cn, Document } from "../web/kit.tsx";
import { company, person, type Ctx, type Deps, type RouteDef } from "../web/routes.ts";
import { continueToTeam, finishSetup, sendOrganization, sendTeam, skipOrganization, skipTeam, type SetupCtx, type SetupUpload, type Work } from "./flow.ts";
import { setupView, type SetupShown, type SetupView } from "./view.ts";

type Step = "organization" | "team";

const START = {
  organization: {
    title: "Tell us about your organization",
    line: "Name, address, website, what it does and what you sell.",
    placeholder: "e.g. “Fernwood Labs, 210 Congress Ave, Austin. fernwood.dev. We build developer tools, Fernwood CI and Fernwood Trace, sold monthly to engineering teams.”",
    skip: "Skip for now",
    opener: "Tell us about your organization.",
    accept: ".pdf",
  },
  team: {
    title: "Tell us about your team",
    line: "Who leads the company, and who reports to whom?",
    placeholder: "e.g. “I’m the founder. Priya leads engineering, Dev leads growth, Krishna runs ops, Lena is our part-time accountant.”",
    skip: "Skip this step, I’ll add people later",
    opener: "Tell us about your team.",
    accept: ".csv,.xlsx",
  },
};

// Bike 1's lib/messages NO_MODEL.setup (O3): nothing typed can be read, so the steps can be skipped; a team file still works.
const NO_MODEL = "Reading your answer needs an AI model, and this Bike has none yet, so skip this step for now. You can fill in your company’s details in Settings, and add a key in Settings › AI later.";

const STEPS = ["Address", "Organization", "Team"] as const;
const TH = "border-b border-[#CAD5E2] py-2 pr-3 text-left text-[15px] font-semibold";
const TD = "border-b border-line py-2 pr-3 align-top text-[15.5px]";
const PRIMARY = "inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-[6px] bg-primary px-4 text-[15px] font-medium text-white hover:bg-primary-hover disabled:cursor-default disabled:opacity-35";
const QUIET = "cursor-pointer text-[15px] text-muted hover:text-ink";

const setupCtx = (c: Ctx, d: Deps): SetupCtx => ({ sql: d.sql, company: company(c).address, by: person(c).id, now: d.now });
const addressOf = (c: Ctx, d: Deps) => `${company(c).address}.${d.rootHost}`;
const load = (c: Ctx, d: Deps) => setupView(d.sql, company(c).address, person(c).id, d.now());

// The setup header (the company and its address, then the three steps) and the page below a line (2a–2f).
function Frame({ step, name, address, children }: { step: 2 | 3 | 4; name: string; address: string; children?: Child }) {
  return (
    <div class="flex min-h-screen flex-col bg-white text-ink">
      <header class="flex h-14 flex-wrap items-center justify-between gap-4 border-b border-line px-5">
        <span class="inline-flex items-center gap-2 text-base font-medium">
          <BikeMark size={22} />
          {name}
          <span class="text-[15px] font-normal text-muted">· {address}</span>
        </span>
        <div class="flex items-center gap-2">
          {STEPS.map((s, i) => {
            const n = i + 1;
            const state = n < step ? "done" : n === step ? "current" : "next";
            return (
              <>
                {i > 0 ? <span class="h-px w-6 bg-line" /> : null}
                <span class={cn("inline-flex items-center gap-1.5 text-[15px]", state === "next" ? "text-muted" : "font-medium text-ink")}>
                  <span
                    class={cn(
                      "inline-flex size-5 items-center justify-center rounded-full text-[13.5px]",
                      state === "next" ? "border border-line bg-white text-muted" : state === "current" ? "bg-primary text-white" : "bg-primary-deep text-white",
                    )}
                  >
                    {state === "done" ? <Icon name="check" size={12} strokeWidth={2} /> : n}
                  </span>
                  {s}
                </span>
              </>
            );
          })}
        </div>
        <span class="flex w-40 justify-end" />
      </header>
      <div class="flex-1 overflow-auto">
        <div class="flex justify-center">
          <div class="box-border flex w-[680px] max-w-full flex-col gap-[18px] px-6 py-10">{children}</div>
        </div>
      </div>
    </div>
  );
}

function Table({ head, rows, widths = [] }: { head: string[]; rows: Child[][]; widths?: (string | undefined)[] }) {
  return (
    <table class="my-0.5 w-full border-collapse">
      <thead>
        <tr>
          {head.map((h, i) => (
            <th class={TH} style={widths[i] ? `width:${widths[i]}` : undefined}>
              {h}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr>
            {r.map((cell) => (
              <td class={TD}>{cell}</td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

// Enter sends, Shift+Enter is a new line (as Bike 1's message box).
const ENTER_SENDS = { "@keydown.enter": "if (!$event.shiftKey) { $event.preventDefault(); if (t.trim() || f) $el.form.requestSubmit() }" };

const muted = (s: string) => <span class="text-muted">{s}</span>;
const list = (names: string[]) => (names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`);

// 2b and 2d's box (a few lines, a paperclip, Send), and 2c and 2e's one-line reply box: one form, the files with it.
function MessageForm({ step, reply, noModel, busy }: { step: Step; reply: boolean; noModel: boolean; busy: boolean }) {
  const fileInput = (
    <label class="inline-flex cursor-pointer items-center text-muted hover:text-ink" aria-label="Attach a file">
      <Icon name="paperclip" size={reply ? 16 : 14} />
      <input type="file" name="file" accept={START[step].accept} multiple={step === "organization"} hidden {...{ "@change": "f = $el.files.length" }} />
    </label>
  );
  // Send waits for something to send: words or a file (as Bike 1's setup chat).
  return (
    <form method="post" action={`/setup/send?step=${step}`} enctype="multipart/form-data" class="contents" x-data="{ t: '', f: 0 }">
      {reply ? (
        <div class="flex items-end gap-2 rounded-[10px] border border-line px-3 py-2.5">
          {noModel ? (
            <p class="m-0 flex-1 text-[15px] leading-[1.6] text-muted">{NO_MODEL}</p>
          ) : (
            <textarea name="text" aria-label="Reply" rows={1} placeholder="Reply to correct anything…" x-model="t" {...ENTER_SENDS} class="min-h-6 flex-1 resize-none border-none text-base outline-none" />
          )}
          <button type="submit" aria-label="Send" disabled {...(busy ? {} : { ":disabled": "!t.trim() && !f" })} class="inline-flex size-7 cursor-pointer items-center justify-center rounded-[6px] bg-primary text-white disabled:bg-primary-border">
            <Icon name="arrow-right" size={14} strokeWidth={2} />
          </button>
          {fileInput}
        </div>
      ) : (
        <div class="flex flex-col gap-3 rounded-[12px] border border-line bg-white p-3.5 shadow-[0_2px_8px_rgba(0,0,0,.04)] focus-within:border-primary focus-within:shadow-[0_0_0_3px_#DCEEFF]">
          {noModel ? (
            <p class="m-0 text-[15px] leading-[1.6] text-muted">{NO_MODEL}</p>
          ) : (
            <textarea name="text" aria-label="Your answer" rows={3} placeholder={START[step].placeholder} x-model="t" {...ENTER_SENDS} class="resize-none border-none text-[15px] leading-[1.6] outline-none" />
          )}
          <div class="flex items-center gap-2">
            <label class="inline-flex size-[30px] cursor-pointer items-center justify-center rounded-[6px] border border-line bg-white text-muted hover:text-ink" aria-label="Attach a file">
              <Icon name="paperclip" size={14} />
              <input type="file" name="file" accept={START[step].accept} multiple={step === "organization"} hidden {...{ "@change": "f = $el.files.length" }} />
            </label>
            <span class="flex-1" />
            <button type="submit" disabled {...(busy ? {} : { ":disabled": "!t.trim() && !f" })} class={cn(PRIMARY, "px-3.5")}>
              Send
              <Icon name="arrow-right" size={14} />
            </button>
          </div>
        </div>
      )}
    </form>
  );
}

function Skip({ step, busy }: { step: Step; busy: boolean }) {
  return (
    <form method="post" action={`/setup/skip?step=${step}`} class="flex justify-center">
      <button type="submit" disabled={busy} class={QUIET}>
        {START[step].skip}
      </button>
    </form>
  );
}

function Next({ label, action, busy }: { label: string; action: string; busy: boolean }) {
  return (
    <form method="post" action={action} class="flex gap-2">
      <button type="submit" disabled={busy} class={PRIMARY}>
        {label}
      </button>
    </form>
  );
}

function Reply({ m, step, busy }: { m: SetupShown & { from: "bike" }; step: Step; busy: boolean }) {
  if (m.kind === "working")
    return (
      <span class="inline-flex size-4 self-start text-primary-text" aria-label="Bike is reading">
        <Icon name="loader" size={16} strokeWidth={2} class="animate-spin" />
      </span>
    );
  if (m.kind === "failed") return <div class="whitespace-pre-line">{m.text}</div>;
  if (m.kind === "organization")
    return (
      <>
        <div>{m.text}</div>
        <Table
          head={["Detail", "What I have"]}
          widths={["182px"]}
          rows={[...m.rows.map(([k, v]) => [k, v ?? muted("Not given yet.")]), ["Legal name and tax ID", muted("Legal name and tax ID aren’t needed for now.")]]}
        />
        {m.missing.map((x) => (
          <div>{x}</div>
        ))}
        {m.latest ? <Next label="Continue to your team" action="/setup/continue" busy={busy} /> : null}
      </>
    );
  return (
    <>
      <div>{m.text}</div>
      <Table head={["Name", "Title", "Reports", "Role"]} widths={[undefined, "202px", "92px", "112px"]} rows={m.leads.map((l) => [l.name, l.title, l.reports ? String(l.reports) : muted("—"), l.role])} />
      {m.problems.map((x) => (
        <div>{x}</div>
      ))}
      <div>Reply to correct anything, for example “Lena reports to Krishna”.</div>
      {m.latest && step === "team" ? <Next label="Finish setup" action="/setup/finish" busy={busy} /> : null}
    </>
  );
}

function Admin({ m }: { m: SetupShown & { from: "admin" } }) {
  return (
    <div class="flex justify-end">
      <div class="max-w-[80%] rounded-[12px] bg-fill px-3.5 py-2.5 text-base leading-[1.55]">
        {m.files.map((f) => (
          <div class="mb-1 flex items-center gap-1.5">
            <Icon name="paperclip" size={14} />
            {f.name}
          </div>
        ))}
        {m.text}
      </div>
    </div>
  );
}

// The conversation of 2c and 2e; it asks for itself again every second while Bike reads.
function Conversation({ view, noModel, error }: { view: SetupView & { step: Step }; noModel: boolean; error?: string }) {
  const step = view.step;
  const busy = view.working;
  const last = view.messages.at(-1);
  return (
    <div id="setup-chat" class="flex flex-col gap-[18px]" {...(busy ? { "hx-get": "/setup/chat", "hx-trigger": "every 1s", "hx-swap": "outerHTML" } : {})}>
      <div class="text-base leading-[1.6]">{START[step].opener}</div>
      {view.messages.map((m) =>
        m.from === "admin" ? (
          <Admin m={m} />
        ) : (
          <div class="flex flex-col gap-2.5 text-base leading-[1.6]">
            <Reply m={m} step={step} busy={busy} />
          </div>
        ),
      )}
      <MessageForm step={step} reply noModel={noModel} busy={busy} />
      {error ? <div class="text-sm text-danger">{error}</div> : null}
      {/* A reply that failed (no model, or the model refused) never strands the admin: the step can still be skipped. */}
      {last?.from === "bike" && last.kind === "failed" ? <Skip step={step} busy={busy} /> : null}
    </div>
  );
}

function Start({ step, noModel, error }: { step: Step; noModel: boolean; error?: string }) {
  return (
    <>
      <div class="flex flex-col items-center gap-3 pt-6 text-center">
        <BikeMark size={40} />
        <h1 class="m-0 text-2xl font-semibold tracking-[-0.01em]">{START[step].title}</h1>
        <p class="m-0 max-w-[520px] text-[15px] leading-[1.55] text-muted">{START[step].line}</p>
      </div>
      {step === "team" ? (
        <>
          <form method="post" action="/setup/send?step=team" enctype="multipart/form-data" x-data {...{ "@change": "$el.submit()" }} class="flex flex-col items-center gap-2 rounded-[12px] border-[1.5px] border-dashed border-line bg-page p-[22px]">
            <span class="inline-flex text-muted">
              <Icon name="file" size={22} />
            </span>
            <span class="text-base font-medium">Drop your team spreadsheet</span>
            <div class="flex gap-2 pt-1">
              <label class="inline-flex h-8 cursor-pointer items-center rounded-[6px] border border-line bg-white px-3 text-[15px] font-medium hover:bg-fill">
                Choose a file
                <input type="file" name="file" accept=".csv,.xlsx" hidden />
              </label>
              <a href="/setup/template.csv" download class="inline-flex h-8 items-center gap-1.5 px-2.5 text-[15px] font-medium text-primary-deep underline decoration-primary-border underline-offset-[3px]">
                <Icon name="download" size={14} />
                Download CSV template
              </a>
            </div>
          </form>
          <div class="flex items-center gap-2.5 text-[15px] text-muted">
            <span class="h-px flex-1 bg-line" />
            or tell us
            <span class="h-px flex-1 bg-line" />
          </div>
        </>
      ) : null}
      <MessageForm step={step} reply={false} noModel={noModel} busy={false} />
      {error ? <div class="text-sm text-danger">{error}</div> : null}
      <Skip step={step} busy={false} />
    </>
  );
}

function Done({ view, address }: { view: SetupView & { step: "done" }; address: string }) {
  return (
    <div class="flex flex-col gap-2.5 text-base leading-[1.6]">
      <div>
        <b class="font-semibold">{view.name} is set up.</b> {view.people === 1 ? "You are in People." : `Your ${view.people} people are in People.`} There are no apps yet: on Home, describe what you want to run, and Bike builds it.
      </div>
      {view.leftOut.length ? <div>{`${list(view.leftOut)} ${view.leftOut.length === 1 ? "has" : "have"} no work email yet, so ${view.leftOut.length === 1 ? "isn’t" : "aren’t"} in People. Add them in People.`}</div> : null}
      {view.noManager.length ? <div>{`${list(view.noManager)} ${view.noManager.length === 1 ? "has" : "have"} no manager in People yet, because their manager has no work email. Set it in People.`}</div> : null}
      <Table
        head={["Setup", "Detail"]}
        widths={["182px"]}
        rows={[
          ["Organization", view.organization],
          ["Team", view.team],
          ["Address", address],
        ]}
      />
      <div class="flex gap-2">
        <a href="/home" class={PRIMARY}>
          Go to Home
        </a>
      </div>
    </div>
  );
}

async function setupPage(c: Ctx, d: Deps, opts: { error?: string; justDone?: boolean } = {}) {
  const view = await load(c, d);
  if (view.step === "done" && !opts.justDone) return c.redirect("/home", 303);
  const address = addressOf(c, d);
  const noModel = !(await hasModel(d.sql, company(c).address));
  const body =
    view.step === "done" ? (
      <Frame step={4} name={view.name} address={address}>
        <Done view={view} address={address} />
      </Frame>
    ) : (
      <Frame step={view.step === "organization" ? 2 : 3} name={view.name} address={address}>
        {view.messages.length ? <Conversation view={view} noModel={noModel} {...(opts.error ? { error: opts.error } : {})} /> : <Start step={view.step} noModel={noModel && view.step === "organization"} {...(opts.error ? { error: opts.error } : {})} />}
      </Frame>
    );
  return c.html(<Document title={`Set up · ${view.name}`}>{body}</Document>);
}

// A kernel call from a form: refused in plain words on the page; anything else is a real error.
async function act(c: Ctx, d: Deps, fn: (tx: postgres.TransactionSql, s: SetupCtx) => Promise<void>, then = "/setup") {
  try {
    await d.sql.begin((tx) => fn(tx, setupCtx(c, d)));
  } catch (e) {
    if (e instanceof KernelError) return setupPage(c, d, { error: e.message });
    throw e;
  }
  return c.redirect(then, 303);
}

const stepOf = (c: Ctx): Step => (c.req.query("step") === "team" ? "team" : "organization");

async function uploadsOf(c: Ctx): Promise<{ text: string; files: SetupUpload[] }> {
  const form = await c.req.parseBody({ all: true });
  const picked = ([] as unknown[]).concat(form.file ?? []).filter((f): f is File => f instanceof File && f.size > 0);
  const files = await Promise.all(picked.map(async (f) => ({ name: f.name, body: new Uint8Array(await f.arrayBuffer()) })));
  return { text: String(form.text ?? ""), files };
}

export const setupRoutes: RouteDef[] = [
  { method: "get", path: "/setup", access: "admin", handle: (c, d) => setupPage(c, d) },
  {
    method: "get",
    path: "/setup/chat",
    access: "admin",
    partOf: "/setup",
    handle: async (c, d) => {
      const view = await load(c, d);
      if (view.step === "done") return c.html(<div id="setup-chat" />);
      const noModel = !(await hasModel(d.sql, company(c).address));
      return c.html(<Conversation view={view} noModel={noModel} />);
    },
  },
  {
    method: "post",
    path: "/setup/send",
    access: "admin",
    partOf: "/setup",
    handle: async (c, d) => {
      const step = stepOf(c);
      const { text, files } = await uploadsOf(c);
      let work: Work | undefined;
      const res = await act(c, d, async (tx, s) => {
        work = await (step === "organization" ? sendOrganization : sendTeam)(tx, s, text, files);
      });
      // Prompt 8 reads the message after the response; the page shows Bike working until it is done.
      if (work) void work().catch((e) => console.error(e));
      return res;
    },
  },
  { method: "post", path: "/setup/continue", access: "admin", partOf: "/setup", handle: (c, d) => act(c, d, continueToTeam) },
  { method: "post", path: "/setup/skip", access: "admin", partOf: "/setup", handle: (c, d) => act(c, d, stepOf(c) === "organization" ? skipOrganization : skipTeam, stepOf(c) === "team" ? "/setup/done" : "/setup") },
  {
    method: "post",
    path: "/setup/finish",
    access: "admin",
    partOf: "/setup",
    handle: (c, d) => act(c, d, finishSetup, "/setup/done"),
  },
  // 2f, right after Finish setup (or skipping the team).
  { method: "get", path: "/setup/done", access: "admin", partOf: "/setup", handle: (c, d) => setupPage(c, d, { justDone: true }) },
  // 2g: "Download CSV template" on the team step. The same file for everyone; it holds no company data.
  {
    method: "get",
    path: "/setup/template.csv",
    access: "admin",
    partOf: "/setup",
    handle: () => new Response(TEAM_TEMPLATE, { headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="${TEAM_TEMPLATE_NAME}"` } }),
  },
];
