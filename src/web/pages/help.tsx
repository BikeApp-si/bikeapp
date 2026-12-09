// An app's Help (Bike 1's components/tutorial/tutorial.tsx; 0.4, M24; G6): the Help button in the app's top bar and
// the card above its table share one tutorial, read (or written once for this person's access) through the kernel, and
// one panel. The card shows on a new app and after a change to the reader's own steps, until "Got it". It sits above
// the table, compact, so a sheet with many rows still shows it first. With no AI model there is no Help at all.
import { hasModel } from "../../ai/settings.ts";
import { KernelError } from "../../kernel/company.ts";
import { asPerson } from "../../kernel/reads.ts";
import { closeTutorial, type Tutorial, type TutorialCard } from "../../kernel/tutorial.ts";
import { schemaFor } from "../../tables/apply.ts";
import { q } from "../../tables/ddl.ts";
import { tutorialFor, type TutorialAnswer } from "../../tutorials/write.ts";
import { Icon } from "../icons.tsx";
import { cn } from "../kit.tsx";
import { company, person, type Ctx, type Deps, type RouteDef } from "../routes.ts";

const PAGE = "/a/:app";
const ICON_BUTTON = "inline-flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-[6px] text-icon outline-none hover:bg-active-nav";
const NEW = "shrink-0 rounded-[4px] bg-primary-light px-1.5 text-[12px] font-medium text-primary-text";

// The Help button in the top bar, beside the ⋯ menu; it opens the panel.
export function HelpButton({ base }: { base: string }) {
  return (
    <button type="button" aria-label="Help" class={ICON_BUTTON} hx-get={`${base}/help`} hx-target="#panel" hx-swap="outerHTML">
      <Icon name="circle-help" size={16} />
    </button>
  );
}

// Where the card goes, above the table: it asks for itself once the page has drawn, so the page never waits on the AI.
export function HelpCardSlot({ base }: { base: string }) {
  return <div id="help-card" hx-get={`${base}/help/card`} hx-trigger="load" hx-swap="outerHTML" />;
}

// A title line, the first three steps side by side, Read all and Got it. Folds to one line, remembered in the browser.
export function HelpCard({ base, name, app, tutorial, card }: { base: string; name: string; app: string; tutorial: Tutorial; card: NonNullable<TutorialCard> }) {
  const title = card.kind === "changed" ? `${name} has changed` : `Help: ${name}`;
  const key = JSON.stringify(`bike:tutorial-folded:${app}`);
  return (
    <section
      id="help-card"
      aria-label={title}
      class="mx-5 mt-3 rounded-[10px] border border-primary-border bg-white px-4 py-3"
      x-data={`{ folded: localStorage.getItem(${key}) === '1', fold() { this.folded = !this.folded; this.folded ? localStorage.setItem(${key}, '1') : localStorage.removeItem(${key}) } }`}
    >
      <div class="flex items-center gap-2">
        <span class="inline-flex shrink-0 text-primary-text">
          <Icon name="graduation-cap" size={16} />
        </span>
        <h2 class="m-0 min-w-0 flex-1 truncate text-[15px] font-semibold">
          {title}
          {card.kind === "changed" && card.change ? <span class="font-normal text-muted"> · {card.change}</span> : null}
        </h2>
        <button type="button" class="cursor-pointer text-[14.5px] text-primary-text hover:underline" hx-get={`${base}/help`} hx-target="#panel" hx-swap="outerHTML">
          Read all
        </button>
        <button type="button" class="inline-flex h-8 cursor-pointer items-center rounded-[6px] border border-line bg-white px-3 text-[14.5px] font-medium text-ink hover:bg-fill" hx-post={`${base}/help/seen`} hx-target="#help-card" hx-swap="outerHTML">
          Got it
        </button>
        <button type="button" class="inline-flex size-7 cursor-pointer items-center justify-center rounded-[6px] text-muted hover:bg-page" {...{ ":aria-label": "folded ? 'Show' : 'Fold'", ":aria-expanded": "!folded", "@click": "fold()" }}>
          <span class="inline-flex transition-transform" {...{ ":class": "folded && '-rotate-90'" }}>
            <Icon name="chevron-down" size={15} />
          </span>
        </button>
      </div>
      <ol class="mt-2.5 grid grid-cols-3 gap-4" x-show="!folded">
        {tutorial.steps.slice(0, 3).map((s, i) => (
          <li class="flex min-w-0 gap-2">
            <span class="inline-flex size-5 shrink-0 items-center justify-center rounded-full bg-primary-light text-[12px] font-semibold text-primary-text">{i + 1}</span>
            <span class="flex min-w-0 flex-col">
              <span class="flex items-center gap-1.5 text-[14.5px] font-medium text-ink">
                <span class="truncate">{s.title}</span>
                {card.isNew.includes(s.title) ? <span class={NEW}>New</span> : null}
              </span>
              <span class="line-clamp-2 text-[13.5px] leading-[1.45] text-muted">{s.text}</span>
            </span>
          </li>
        ))}
      </ol>
    </section>
  );
}

function List({ title, items }: { title: string; items: string[] }) {
  return (
    <section class="flex flex-col gap-1.5">
      <h3 class="m-0 text-[13.5px] font-medium text-muted">{title}</h3>
      <ul class="m-0 flex list-disc flex-col gap-1 pl-5 text-[15px] leading-[1.55] text-nav">
        {items.map((x) => (
          <li>{x}</li>
        ))}
      </ul>
    </section>
  );
}

// The whole tutorial, in a panel from the right like a record's; or why there's none yet.
export function HelpPanel({ name, out }: { name: string; out: TutorialAnswer }) {
  const isNew = (title: string) => out.ok && !!out.state.card?.isNew.includes(title);
  return (
    <aside id="panel" role="dialog" aria-label={`${name} · Help`} class="fixed top-0 right-0 z-20 flex h-screen w-[560px] flex-col border-l border-line bg-white" x-data {...{ "@keydown.escape.window": "$el.outerHTML = '<div id=\"panel\"></div>'" }}>
      <div class="flex h-14 shrink-0 items-center gap-2 border-b border-line pr-3 pl-6">
        <span class="inline-flex text-primary-text">
          <Icon name="graduation-cap" size={18} />
        </span>
        <h2 class="m-0 flex-1 text-[15px] font-medium">{name} · Help</h2>
        <button type="button" aria-label="Close" class={cn(ICON_BUTTON, "hover:bg-page")} {...{ "@click": "$root.outerHTML = '<div id=\"panel\"></div>'" }}>
          <Icon name="x" size={16} />
        </button>
      </div>
      <div class="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto px-6 py-5">
        {out.ok ? (
          <>
            <p class="m-0 text-base leading-[1.6] text-ink">{out.state.tutorial.purpose}</p>
            <ol class="m-0 flex list-none flex-col gap-4 p-0">
              {out.state.tutorial.steps.map((s, i) => (
                <li class="flex gap-3">
                  <span class="inline-flex size-6 shrink-0 items-center justify-center rounded-full bg-primary-light text-[13px] font-semibold text-primary-text">{i + 1}</span>
                  <span class="flex flex-col gap-1">
                    <span class="flex items-center gap-1.5 text-[15px] font-semibold text-ink">
                      {s.title}
                      {isNew(s.title) ? <span class={NEW}>New</span> : null}
                    </span>
                    <span class="text-[15px] leading-[1.55] text-nav">{s.text}</span>
                  </span>
                </li>
              ))}
            </ol>
            {out.state.tutorial.waits.length ? <List title="Waits on" items={out.state.tutorial.waits} /> : null}
            {out.state.tutorial.cannot.length ? <List title="You can't" items={out.state.tutorial.cannot} /> : null}
          </>
        ) : (
          <p class="m-0 text-[15px] text-danger">{out.error}</p>
        )}
      </div>
    </aside>
  );
}

const who = (c: Ctx, d: Deps) => ({ company: company(c).address, person: person(c).id, now: d.now() });

// The tutorial, or a plain line when it can't be written now (the AI, the network): never an error page.
async function answerFor(c: Ctx, d: Deps): Promise<TutorialAnswer | null> {
  try {
    return await tutorialFor(d.sql, who(c, d), c.req.param("app")!);
  } catch (e) {
    if (e instanceof KernelError) return null;
    console.error(e);
    return { ok: false, error: "Bike couldn't write this app's help just now. Try again in a moment." };
  }
}

const appName = async (c: Ctx, d: Deps) => {
  const S = q(schemaFor(company(c).address));
  const [a] = await d.sql.unsafe<{ name: string }[]>(`select v.file ->> 'name' as name from ${S}.apps a join ${S}.app_versions v on v.app = a.id and v.version = a.version where a.id = $1 or a.key = $1`, [c.req.param("app")!]);
  return a?.name ?? "This app";
};

const introduces = async (c: Ctx, d: Deps) => {
  const [a] = await d.sql.unsafe<{ introduce: boolean }[]>(`select introduce from ${q(schemaFor(company(c).address))}.apps where (id = $1 or key = $1) and removed_at is null`, [c.req.param("app")!]);
  return !!a?.introduce;
};

export const helpRoutes: RouteDef[] = [
  {
    method: "get",
    path: `${PAGE}/help`,
    access: "person",
    partOf: PAGE,
    handle: async (c, d) => {
      const out = await answerFor(c, d);
      if (!out) return c.notFound();
      return c.html(<HelpPanel name={out.ok ? out.state.capability : await appName(c, d)} out={out} />);
    },
  },
  {
    method: "get",
    path: `${PAGE}/help/card`,
    access: "person",
    partOf: PAGE,
    handle: async (c, d) => {
      const empty = c.html(<div id="help-card" />);
      if (!(await introduces(c, d)) || !(await hasModel(d.sql, company(c).address))) return empty;
      const out = await answerFor(c, d);
      if (!out?.ok || !out.state.card) return empty;
      return c.html(<HelpCard base={`/a/${c.req.param("app")}`} name={out.state.capability} app={out.state.app} tutorial={out.state.tutorial} card={out.state.card} />);
    },
  },
  {
    method: "post",
    path: `${PAGE}/help/seen`,
    access: "person",
    partOf: PAGE,
    handle: async (c, d) => {
      const w = who(c, d);
      await asPerson(d.sql, w.company, w.person, w.now, (call) => closeTutorial(call, c.req.param("app")!, w.now)).catch((e) => (e instanceof KernelError ? null : Promise.reject(e)));
      return c.html(<div id="help-card" />);
    },
  },
];
