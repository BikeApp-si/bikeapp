// Email in (plan §9m, H2), on screen: the app's ⋯ menu opens its address to copy, with Turn on and Turn off (admins;
// the kernel checks); a row proposed from an email waits in its sender's Inbox under "By email", and opens as a form
// to check and change, with Decline and Add. Add saves it through the kernel, as them, by email.
import type { Column } from "../../appfile/file.ts";
import { KernelError } from "../../kernel/company.ts";
import { addEmailed, declineEmailed, emailInFor, emailProposal, setEmailIn, type EmailInState, type EmailProposal } from "../../kernel/email-in.ts";
import { asPerson } from "../../kernel/reads.ts";
import { appOf, sheetOf } from "../../kernel/setup.ts";
import { companyFormats } from "../../kernel/settings.ts";
import { dayIn, type Formats } from "../../lib/format.ts";
import { Icon, SystemIcon } from "../icons.tsx";
import { Button, cn, Shell, TopBar } from "../kit.tsx";
import { FileField } from "../record/file-question.tsx";
import { company, person, type Ctx, type Deps, type RouteDef } from "../routes.ts";
import { ValueInput, valuesFrom } from "./app.tsx";
import { shellFor } from "./frame.tsx";
import { choicesFor, quickColumns } from "./sheet.ts";

const who = (c: Ctx, d: Deps) => ({ company: company(c).address, person: person(c).id, now: d.now() });

// ---- The app's address (admins).

export function EmailInDialog({ state, base, problem }: { state: EmailInState; base: string; problem?: string }) {
  return (
    <div x-data="{ open: true, copied: false }" x-show="open" class="fixed inset-0 z-40 flex items-center justify-center bg-[rgba(15,23,43,.32)]" {...{ "@keydown.escape.window": "open = false" }}>
      <div role="dialog" aria-modal="true" aria-labelledby="email-in-title" class="flex w-[480px] flex-col gap-3.5 rounded-[12px] bg-white p-5 shadow-[0_24px_48px_rgba(15,23,43,.2)]">
        <h2 id="email-in-title" class="m-0 text-base font-semibold">
          Email in
        </h2>
        <p class="m-0 text-[15px] leading-[1.55] text-nav">
          People here can email or forward a receipt, an invoice or a quote to this address. Each email becomes a new row in {state.sheetName}, waiting in their Inbox for them to check and add.
        </p>
        {state.address ? (
          <div class="flex items-center gap-2">
            <input readonly aria-label="Address" value={state.address} class="h-9 min-w-0 flex-1 rounded-[6px] border border-line bg-fill px-3 font-mono text-[14px] text-ink" />
            <Button {...{ "@click": `navigator.clipboard.writeText(${JSON.stringify(state.address)}); copied = true` }}>
              <span x-text="copied ? 'Copied' : 'Copy'">Copy</span>
            </Button>
          </div>
        ) : (
          <p class="m-0 text-[15px] text-muted">Email in is off.</p>
        )}
        {problem ? (
          <p role="alert" class="m-0 text-[15px] text-danger">
            {problem}
          </p>
        ) : null}
        <div class="flex justify-end gap-2">
          <Button {...{ "@click": "open = false" }}>Close</Button>
          <button
            type="button"
            class={cn("inline-flex h-9 cursor-pointer items-center rounded-[6px] px-3 text-[15px] font-medium", state.on ? "border border-line bg-white text-ink hover:bg-fill" : "bg-primary text-white hover:bg-primary-hover")}
            hx-post={`${base}/email-in?on=${state.on ? "0" : "1"}`}
            hx-target="#dialog"
            hx-swap="innerHTML"
          >
            {state.on ? "Turn off" : "Turn on"}
          </button>
        </div>
      </div>
    </div>
  );
}

// ---- A row proposed from an email.

type Field = { column: Column; choices: { id: string; name: string }[] | null };
type Shown = { p: EmailProposal; fields: Field[]; formats: Formats };

// The sheet's new-row questions, and every field the email filled, in the sheet's order.
async function shownOf(c: Ctx, d: Deps, id: string): Promise<Shown> {
  const p = await emailProposal(d.sql, who(c, d), id);
  return asPerson(d.sql, company(c).address, person(c).id, d.now(), async (call) => {
    const app = appOf(call.setup, p.app);
    const sheet = sheetOf(app, p.sheet);
    const asked = new Set(quickColumns(sheet, { id: app.id, file: app.file, others: call.setup.apps }).map((x) => x.id));
    const fields: Field[] = [];
    for (const column of sheet.columns) {
      if (column.type === "computed" || column.type === "step" || !(asked.has(column.id) || p.values[column.id] !== undefined)) continue;
      fields.push({ column, choices: await choicesFor(call, app, column) });
    }
    return { p, fields, formats: await companyFormats(call.tx, company(c).address) };
  });
}

function ProposalForm({ s, typed, problem }: { s: Shown; typed?: Record<string, unknown>; problem?: string }) {
  const { p } = s;
  const names = new Map(p.files.map((f) => [f.id, f.name]));
  return (
    <form id="emailed" class="flex flex-col gap-4" hx-post={`/inbox/email/${p.id}/add`} hx-target="#emailed" hx-swap="outerHTML">
      <p class="m-0 text-[15px] leading-[1.55] text-nav">
        From your email “{p.subject}” to {p.appName}. Check it, then add it.
      </p>
      {p.couldNotRead ? <p class="m-0 text-[15px] text-muted">{p.couldNotRead}</p> : null}
      {p.problems.map((x) => (
        <p class="m-0 text-[15px] text-danger">{x}</p>
      ))}
      <div class="flex flex-col gap-3 rounded-[10px] border border-line bg-white p-4">
        {s.fields.map(({ column, choices }) => {
          const key = `v.${column.id}`;
          const typedText = typed && typeof typed[key] === "string" ? String(typed[key]) : undefined;
          if (column.type === "file") {
            const value = typed ? typedText || null : typeof p.values[column.id] === "string" ? String(p.values[column.id]) : null;
            return (
              <div class="flex items-center gap-3">
                <span class="w-40 shrink-0 text-[14.5px] text-muted">{column.name}</span>
                <FileField column={column} value={value} name={value ? (names.get(value) ?? "File") : null} action={`/a/${p.appKey}/upload?sheet=${p.sheet}&col=${column.id}`} flat />
              </div>
            );
          }
          return (
            <label class="flex items-center gap-3">
              <span class="w-40 shrink-0 text-[14.5px] text-muted">{column.name}</span>
              <ValueInput column={column} value={p.values[column.id]} choices={choices} f={s.formats} {...(typedText !== undefined ? { typed: typedText } : {})} />
            </label>
          );
        })}
      </div>
      {problem ? (
        <p role="alert" class="m-0 text-[15px] text-danger">
          {problem}
        </p>
      ) : null}
      <div class="flex justify-end gap-2">
        <Button hx-post={`/inbox/email/${p.id}/decline`} hx-target="#emailed" hx-swap="outerHTML">
          Decline
        </Button>
        <button type="submit" class="inline-flex h-9 cursor-pointer items-center rounded-[6px] bg-primary px-4 text-[15px] font-medium text-white hover:bg-primary-hover">
          Add {p.rowName}
        </button>
      </div>
    </form>
  );
}

// In the Inbox's To do: what waits on this person from their emails.
export function EmailedItems({ items }: { items: EmailProposal[] }) {
  if (!items.length) return null;
  return (
    <section aria-label="By email" class="flex flex-col gap-2">
      <h2 class="m-0 mt-2.5 flex items-center gap-2 px-1 text-[12.5px] font-medium text-muted">
        <span class="inline-flex">
          <Icon name="mail" size={16} />
        </span>
        By email
      </h2>
      <div class="overflow-hidden rounded-[10px] border border-line bg-white">
        {items.map((p, i) => (
          <a href={`/inbox/email/${p.id}`} class={cn("flex min-h-14 items-center gap-3 px-4 py-2 hover:bg-[#F6F8FB]", i > 0 && "border-t border-line")}>
            <span class="flex min-w-0 flex-1 flex-col gap-0.5">
              <span class="flex items-center gap-2 text-[14.5px]">
                <span class="truncate font-medium text-ink">{p.subject || `A new ${p.rowName}`}</span>
                <span class="shrink-0 text-ink">· Check and add</span>
              </span>
              <span class="truncate text-[13px] text-muted">{[`${p.rowName.charAt(0).toUpperCase()}${p.rowName.slice(1)} in ${p.appName}`, ...p.files.map((f) => f.name)].join(" · ")}</span>
            </span>
            <Icon name="chevron-right" size={16} />
          </a>
        ))}
      </div>
    </section>
  );
}

const Gone = ({ text }: { text: string }) => (
  <div id="emailed" class="flex flex-col gap-3">
    <p class="m-0 text-[15px] text-muted">{text}</p>
    <a href="/inbox" class="text-[15px] text-primary-text hover:text-primary-hover">
      Back to Inbox
    </a>
  </div>
);

export const emailInRoutes: RouteDef[] = [
  {
    method: "post",
    path: "/a/:app/email-in/ask",
    access: "person",
    partOf: "/a/:app",
    handle: async (c, d) => {
      const base = `/a/${c.req.param("app")}`;
      if (!person(c).admin) return c.html(<Gone text="Only admins can turn email in on or off." />);
      return c.html(<EmailInDialog state={await emailInFor(d.sql, who(c, d), c.req.param("app")!)} base={base} />);
    },
  },
  {
    method: "post",
    path: "/a/:app/email-in",
    access: "person",
    partOf: "/a/:app",
    handle: async (c, d) => {
      const base = `/a/${c.req.param("app")}`;
      let problem: string | undefined;
      try {
        await setEmailIn(d.sql, who(c, d), c.req.param("app")!, c.req.query("on") === "1");
      } catch (e) {
        if (!(e instanceof KernelError)) throw e;
        problem = e.message;
      }
      const state = await emailInFor(d.sql, who(c, d), c.req.param("app")!).catch((e) => (e instanceof KernelError ? null : Promise.reject(e)));
      if (!state) return c.html(<Gone text={problem ?? "That app no longer exists."} />);
      return c.html(<EmailInDialog state={state} base={base} {...(problem ? { problem } : {})} />);
    },
  },
  {
    method: "get",
    path: "/inbox/email/:id",
    access: "person",
    handle: async (c, d) => {
      const s = await shownOf(c, d, c.req.param("id") ?? "").catch((e) => (e instanceof KernelError ? null : Promise.reject(e)));
      const shell = await shellFor(c, d);
      return c.html(
        <Shell shell={shell} title="Inbox">
          <TopBar title={s ? `New ${s.p.rowName}` : "Inbox"} icon={<SystemIcon page="inbox" />} parent={{ label: "Inbox", href: "/inbox" }} />
          <div class="flex min-h-0 flex-1 flex-col overflow-auto">
            <div class="mx-auto flex w-full max-w-[720px] flex-col gap-2 px-6 pt-6 pb-10">{s ? <ProposalForm s={s} /> : <Gone text="That isn't waiting on you." />}</div>
          </div>
        </Shell>,
      );
    },
  },
  {
    method: "post",
    path: "/inbox/email/:id/add",
    access: "person",
    partOf: "/inbox/email/:id",
    handle: async (c, d) => {
      const id = c.req.param("id") ?? "";
      const form = await c.req.parseBody();
      const s = await shownOf(c, d, id).catch((e) => (e instanceof KernelError ? null : Promise.reject(e)));
      if (!s) return c.html(<Gone text="That isn't waiting on you." />);
      const got = valuesFrom(form, s.fields.map((f) => f.column), s.formats);
      if ("problem" in got) return c.html(<ProposalForm s={s} typed={form} problem={got.problem} />);
      const now = d.now();
      try {
        const done = await addEmailed(d.sql, { company: company(c).address, person: person(c).id, today: dayIn(now, company(c).timeZone), now }, id, got.values);
        return (c.header("HX-Redirect", `/a/${s.p.appKey}?sheet=${s.p.sheet}&row=${done.rows[0]}`), c.body(null, 200));
      } catch (e) {
        if (!(e instanceof KernelError)) throw e;
        return c.html(<ProposalForm s={s} typed={form} problem={e.errors.join(" ")} />);
      }
    },
  },
  {
    method: "post",
    path: "/inbox/email/:id/decline",
    access: "person",
    partOf: "/inbox/email/:id",
    handle: async (c, d) => {
      try {
        await declineEmailed(d.sql, who(c, d), c.req.param("id") ?? "");
      } catch (e) {
        if (!(e instanceof KernelError)) throw e;
        return c.html(<Gone text={e.message} />);
      }
      return (c.header("HX-Redirect", "/inbox"), c.body(null, 200));
    },
  },
];
