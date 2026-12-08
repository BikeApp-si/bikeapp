// Customize, pictured (V1), from Bike 1's components/customize/picture: a sheet's steps as a flow, who can see and do
// what as a grid, and a waiting change's marks: what it adds in green, what it alters in amber with the old words
// struck through. Drawn from the kernel's picture; nothing here can be edited.
import type { Child } from "hono/jsx";
import type { Cell, Changed, Grid, Mark, PictureFlow, PictureStep } from "../../kernel/customize/picture.ts";
import { Icon } from "../icons.tsx";
import { cn } from "../kit.tsx";
import { Pill, stepTone } from "../table/grid.tsx";

export const NEW = "bg-[#DDF6E2] text-[#18794E]";
export const CHANGED = "bg-[#FEF3C7] text-[#B45309]";

export function MarkTag({ mark }: { mark: Mark }) {
  return <span class={cn("inline-flex h-[18px] shrink-0 items-center whitespace-nowrap rounded-[4px] px-1.5 text-[11.5px] font-semibold", mark === "new" ? NEW : CHANGED)}>{mark === "new" ? "New" : "Changed"}</span>;
}

const Added = ({ children }: { children?: Child }) => <span class={cn("rounded-[3px] px-[3px]", NEW)}>{children}</span>;

// "~~60~~ 90 days before …": the sentence as it will read, the words it replaces struck through beside them.
export function ChangedWords({ change }: { change: Changed }) {
  return (
    <>
      {change.before ? `${change.before} ` : ""}
      {change.was ? <s class="text-muted">{change.was}</s> : null}
      {change.was && change.now ? " " : ""}
      {change.now ? <span class={cn("rounded-[3px] px-[3px]", CHANGED)}>{change.now}</span> : null}
      {change.after ? ` ${change.after}` : ""}
    </>
  );
}

const sentence = (c: Changed) => [c.before, c.now, c.after].filter(Boolean).join(" ");

// A line of plain text with the change's marks in place: a new column or rule lit green, a changed rule as above.
export function MarkedLine({ line, added, changed }: { line: string; added: string[]; changed: Changed[] }) {
  const c = changed.find((x) => line.includes(sentence(x)));
  if (c) {
    const at = line.indexOf(sentence(c));
    return (
      <>
        {line.slice(0, at)}
        <ChangedWords change={c} />
        {line.slice(at + sentence(c).length)}
      </>
    );
  }
  const a = added.find((x) => line.includes(x));
  if (!a) return <>{line}</>;
  const at = line.indexOf(a);
  return (
    <>
      {line.slice(0, at)}
      <Added>{a}</Added>
      <MarkedLine line={line.slice(at + a.length)} added={added.filter((x) => x !== a)} changed={changed} />
    </>
  );
}

// A sheet's steps top to bottom: numbered pills in their step colours joined by a line; under each, what brings a row
// there, its condition and who it waits on; the end steps together at the foot; the plain sentence below.
function StepRow({ step, last }: { step: PictureStep; last: boolean }) {
  const fresh = step.mark === "new";
  return (
    <li class="relative flex gap-2.5 pb-2.5" aria-label={step.name}>
      {last ? null : <span aria-hidden="true" class="absolute top-7 bottom-0 left-[11px] border-l-[1.5px] border-[#CAD5E2]" />}
      <span class={cn("z-[1] inline-flex size-6 shrink-0 items-center justify-center rounded-full border-[1.5px] bg-white text-[11px] font-semibold", fresh ? "border-dashed border-[#18794E] text-[#18794E]" : "border-[#CAD5E2] text-muted")}>{step.n}</span>
      <div class="flex min-w-0 flex-1 flex-col gap-1 pt-0.5">
        <span class="flex flex-wrap items-center gap-2">
          <Pill tone={toneOf(step)} class={cn("h-6 rounded-[6px] px-2 text-[14px] font-medium", fresh && "outline-[1.5px] outline-offset-2 outline-[#18794E] outline-dashed")}>{step.name}</Pill>
          {step.mark ? <MarkTag mark={step.mark} /> : null}
        </span>
        <Notes step={step} />
      </div>
    </li>
  );
}

function Notes({ step }: { step: PictureStep }) {
  if (!step.brings.length && !step.only && !step.waitsOn) return null;
  return (
    <span class="flex flex-col gap-0.5 text-[13.5px] leading-[1.45] text-muted">
      {step.brings.map((b) => (
        <span class="flex flex-wrap items-center gap-1.5">
          {b.change ? <span><ChangedWords change={b.change} /></span> : <span>{b.text}</span>}
          {b.mark ? <MarkTag mark={b.mark} /> : null}
        </span>
      ))}
      {step.only || step.waitsOn ? (
        <span class="flex flex-wrap items-center gap-x-2">
          {step.only ? (
            <span class="inline-flex items-center gap-1">
              <Icon name="filter" size={13} />
              only <span class="font-medium text-nav">{step.only}</span>
            </span>
          ) : null}
          {step.waitsOn ? (
            <span class="inline-flex items-center gap-1">
              <Icon name="hourglass" size={13} />
              waits on <span class="font-medium text-nav">{step.waitsOn}</span>
            </span>
          ) : null}
        </span>
      ) : null}
    </span>
  );
}

// The picture keeps start as a plain flag; the step's own tone, as on the Data tab.
const toneOf = (s: PictureStep) => stepTone({ tone: s.tone, start: s.start ? true : undefined, end: s.end });

const H3 = "m-0 pt-3 pb-2.5 text-[15px] font-semibold text-ink";

export function StepsFlow({ flow, title }: { flow: PictureFlow; title: string }) {
  return (
    <section aria-label={title}>
      <h3 class={H3}>{title}</h3>
      <ol class="m-0 list-none p-0">
        {flow.steps.map((s, i) => (
          <StepRow step={s} last={i === flow.steps.length - 1} />
        ))}
      </ol>
      {flow.ends.length ? (
        <div class="ml-[34px] flex flex-wrap items-center gap-2 text-[13.5px] text-muted">
          then
          {flow.ends.map((e, i) => (
            <span class="inline-flex items-center gap-2">
              {i ? "or" : null}
              <Pill tone={toneOf(e)} class="h-6 rounded-[6px] px-2 text-[14px] font-medium">{e.name}</Pill>
              {e.mark ? <MarkTag mark={e.mark} /> : null}
            </span>
          ))}
        </div>
      ) : null}
      <p class="m-0 mt-2.5 text-[13.5px] leading-[1.5] text-muted">{flow.caption}</p>
    </section>
  );
}

// Who can see and do what as a grid: a row per role with who is in it; Sees, Adds, Edits, Moves, Changes it. The plain
// sentences below.
const CHIP = "whitespace-nowrap rounded-[4px] px-1.5 py-px text-[12.5px]";

function CellView({ cell }: { cell: Cell }) {
  const inner =
    cell.kind === "yes" ? (
      <span class="mx-auto block w-4 text-[#18794E]"><Icon name="check" label="Yes" /></span>
    ) : cell.kind === "no" ? (
      <span class="mx-auto block w-4 text-[#CAD5E2]"><Icon name="minus" label="No" /></span>
    ) : cell.kind === "every" ? (
      <span class={cn(CHIP, "bg-fill text-nav")}>every</span>
    ) : cell.kind === "from" ? (
      <span class={cn(CHIP, "bg-[#EDE9FE] text-[#6D28D9]")}>from {cell.steps!.join(", ")}</span>
    ) : (
      <span class={cn(CHIP, "bg-primary-light text-primary-text")}>{cell.kind}</span>
    );
  return <td class={cn("h-11 border-b border-line px-1.5 text-center", cell.mark && "bg-[#FFFBEB] shadow-[inset_0_0_0_1.5px_#FCD34D]")}>{inner}</td>;
}

export function AccessGrid({ grid }: { grid: Grid }) {
  return (
    <section aria-label="Who can see and do what">
      <h3 class={H3}>Who can see and do what</h3>
      <div class="overflow-hidden rounded-[8px] border border-line">
        <table class="w-full border-collapse text-[14px] [&_tr:last-child>td]:border-b-0">
          <thead>
            <tr class="text-[12.5px] text-muted">
              <th class="w-[40%] border-b border-line" />
              {["Sees", "Adds", "Edits", "Moves", "Changes it"].map((h) => (
                <th class="h-9 border-b border-line px-1.5 font-medium">{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {grid.rows.map((r) => (
              <tr class={cn(r.mark === "new" && "bg-[#F6FDF8]")}>
                <td class="border-b border-line py-1.5 pr-2 pl-3 text-left">
                  <span class="flex items-center gap-1.5 font-medium text-ink">
                    {r.role}
                    {r.on ? <span class="font-normal text-muted">· on {r.on}</span> : null}
                    {r.mark ? <MarkTag mark={r.mark} /> : null}
                  </span>
                  {r.who ? (
                    <span class="block text-[12.5px] leading-[1.6] text-muted">
                      {r.who.split(", ").map((n, j) => (
                        <span class="whitespace-nowrap">
                          {j ? ", " : ""}
                          {n}
                          {r.newMembers.includes(n) ? (
                            <>
                              {" "}
                              <MarkTag mark="new" />
                            </>
                          ) : null}
                        </span>
                      ))}
                    </span>
                  ) : null}
                </td>
                <CellView cell={r.sees} />
                <CellView cell={r.adds} />
                <CellView cell={r.edits} />
                <CellView cell={r.moves} />
                <CellView cell={r.changes} />
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div class="mt-2.5 flex flex-col gap-1 text-[13.5px] leading-[1.5] text-muted">
        {grid.caption.map((l) => (
          <p class="m-0">{l}</p>
        ))}
      </div>
    </section>
  );
}
