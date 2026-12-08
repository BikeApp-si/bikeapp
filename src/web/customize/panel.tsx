// The right side of Customize (6b–6l), from Bike 1's components/customize/text-panel.tsx: "How {app} works" and its
// version line, then the app from the kernel: pictured (V1: its steps as a flow, who can do what as a grid, a waiting
// change marked) or as the plain text, as the person last chose (kept in this browser by Alpine). Both are drawn on the
// server and the switch only shows one. Nothing here can be edited; the admin changes it through the chat.
import type { Picture } from "../../kernel/customize/picture.ts";
import type { TextSection } from "../../kernel/customize/text.ts";
import { Icon } from "../icons.tsx";
import { cn } from "../kit.tsx";
import { AccessGrid, CHANGED, MarkedLine, NEW, StepsFlow } from "./picture.tsx";

const KEPT = "customize-view";
const ORDER = ["Steps", "Who can see and do what"];
const rank = (heading: string) => (ORDER.includes(heading) ? ORDER.indexOf(heading) : ORDER.length);

// Where storage is blocked the choice lasts until the page reloads.
const STATE = `{ view: (() => { try { return localStorage.getItem('${KEPT}') === 'text' ? 'text' : 'picture' } catch { return 'picture' } })() }`;
// Alpine runs an expression, not a statement, so the try sits in a function called at once.
const SAVE = `(() => { try { localStorage.setItem('${KEPT}', view) } catch {} })()`;

// Alpine's :class adds to the fixed classes and takes back only what it added, so which one is on is all bound.
const SWITCH = "cursor-pointer rounded-[5px] px-2.5 py-0.5";
const ON = "bg-white text-ink shadow-[0_1px_2px_rgba(15,23,43,.08)]";
const OFF = "text-muted hover:text-ink";

// highlight: the section a guide answer is about (C2), lit and scrolled into view; nothing else opens.
export function HowItWorks({ appName, versionLine, text, picture, preview, highlight = null }: { appName: string; versionLine: string; text: TextSection[]; picture: Picture; preview: boolean; highlight?: string | null }) {
  const many = picture.flows.length > 1;
  const lit = (heading: string) =>
    heading === highlight ? { "aria-current": "true", class: "-mx-3 rounded-[8px] bg-primary-light px-3 pb-2", "x-init": "$nextTick(() => $el.offsetParent && $el.scrollIntoView({ block: 'nearest' }))" } : {};
  const { added, changed } = picture.marks;
  const section = (s: TextSection, pictured: boolean) => (
    <section {...lit(s.heading)}>
      <div class="pt-3 font-semibold text-ink">{s.heading}</div>
      {s.lines
        // Pictured, a sheet's own "Steps: …" line is its flow.
        .filter((l) => !pictured || !(many && l.startsWith("Steps: ")))
        .map((l) => (
          <div class={s.muted ? "text-muted" : undefined}>{pictured ? <MarkedLine line={l} added={added} changed={changed} /> : l}</div>
        ))}
    </section>
  );
  return (
    <div class="flex w-[560px] shrink-0 flex-col overflow-hidden border-l border-line bg-white" x-data={STATE} x-effect={SAVE}>
      <div class="flex h-14 shrink-0 items-center gap-2.5 border-b border-line pr-4 pl-6">
        <span class="min-w-0 flex-1 truncate text-[15px] font-semibold">How {appName} works</span>
        <span class="shrink-0 text-[13.5px] text-muted">{versionLine}</span>
        <div role="radiogroup" aria-label="Show it as" class="flex rounded-[7px] bg-fill p-0.5 text-[13.5px]">
          {(["picture", "text"] as const).map((v) => (
            <button
              type="button"
              role="radio"
              aria-checked={v === "picture" ? "true" : "false"}
              class={SWITCH}
              {...{ "@click": `view = '${v}'`, ":aria-checked": `view === '${v}'`, ":class": `view === '${v}' ? '${ON}' : '${OFF}'` }}
            >
              {v === "picture" ? "Picture" : "Text"}
            </button>
          ))}
        </div>
      </div>
      <div class="min-h-0 flex-1 overflow-auto px-6 pt-1.5 pb-6 text-[15.5px] leading-[1.75] text-nav">
        <div data-view="picture" x-show="view === 'picture'">
          {preview && picture.summary ? (
            <p class="m-0 mt-3 flex items-start gap-2 rounded-[8px] border border-line px-3 py-2 text-[14px] leading-[1.5]">
              <span class="mt-[3px] shrink-0 text-primary-text">
                <Icon name="sparkles" size={15} />
              </span>
              <span>
                This preview adds <Count mark="new" n={picture.summary.added} /> and <Count mark="changed" n={picture.summary.changed} />. Nothing is live until you apply it.
              </span>
            </p>
          ) : null}
          {/* The pictures first (the flow, then the grid), then what stays text. */}
          {[...text]
            .sort((x, y) => rank(x.heading) - rank(y.heading))
            .map((s) =>
              s.heading === "Steps" ? (
                <section {...lit(s.heading)}>
                  {picture.flows.map((f) => (
                    <StepsFlow flow={f} title="Steps" />
                  ))}
                </section>
              ) : s.heading === "Who can see and do what" ? (
                <section {...lit(s.heading)}>
                  <AccessGrid grid={picture.grid} />
                </section>
              ) : (
                <div>
                  {section(s, true)}
                  {/* With a flow per sheet, each sheet's flow follows its own section. */}
                  {many && s.heading.endsWith(" sheet") ? picture.flows.filter((f) => `${f.sheet} sheet` === s.heading).map((f) => <StepsFlow flow={f} title={`${f.sheet} steps`} />) : null}
                </div>
              ),
            )}
        </div>
        <div data-view="text" x-cloak x-show="view === 'text'">
          {text.map((s) => section(s, false))}
        </div>
      </div>
    </div>
  );
}

// "4 new", "1 changed": the counts in the colours they are marked with below.
function Count({ mark, n }: { mark: "new" | "changed"; n: number }) {
  return (
    <span class={cn("inline-flex h-[18px] items-center whitespace-nowrap rounded-[4px] px-1.5 align-[1px] text-[12px] font-semibold", mark === "new" ? NEW : CHANGED)}>
      {n} {mark}
    </span>
  );
}
