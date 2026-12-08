// Duplicates and gaps (Bike 1's 0.7 S4), from an app's ⋯ menu, admins only: rows that look like the same thing, each
// pair with Merge (shown first, then done on the click), and rows with a required question left empty, each opening
// its row. The kernel finds them and merges (src/kernel/tidy.ts), and checks again that the person is an admin.
import type { Child } from "hono/jsx";
import { KernelError } from "../../kernel/company.ts";
import { appsFor, asPerson } from "../../kernel/reads.ts";
import { findDuplicates, findGaps, mergeRows, previewMerge, type DuplicateGroup, type GapGroup, type MergePreview } from "../../kernel/tidy.ts";
import { dayIn } from "../../lib/format.ts";
import { Icon } from "../icons.tsx";
import { Button, cn, Shell, TopBar } from "../kit.tsx";
import { company, person, type Ctx, type Deps, type RouteDef } from "../routes.ts";
import { shellFor } from "./frame.tsx";

const PAGE = "/a/:app/tidy";

const ctxOf = (c: Ctx, d: Deps) => {
  const now = d.now();
  return { company: company(c).address, person: person(c).id, way: "screen" as const, today: dayIn(now, company(c).timeZone), now };
};

const Box = ({ children }: { children?: Child }) => <div class="overflow-hidden rounded-[10px] border border-line bg-white">{children}</div>;
const Heading = ({ children }: { children?: Child }) => <h2 class="m-0 mt-2.5 px-1 text-[12.5px] font-medium text-muted">{children}</h2>;
const rowClass = (i: number) => cn("flex min-h-12 items-center gap-3 px-4 py-2", i > 0 && "border-t border-line");

function TidyLists({ base, duplicates, gaps }: { base: string; duplicates: DuplicateGroup[]; gaps: GapGroup[] }) {
  return (
    <>
      {duplicates.length ? (
        <section aria-label="Duplicates" class="flex flex-col gap-2">
          <Heading>Duplicates</Heading>
          <Box>
            {duplicates.map((g, i) => (
              <div class={rowClass(i)}>
                <span class="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span class="truncate text-[14.5px] font-medium text-ink">{g.rows.map((r) => r.title).join(" · ")}</span>
                  <span class="text-[13px] text-muted">
                    {g.sheet} · {g.why}
                  </span>
                </span>
                {g.rows.slice(1).map((r) => (
                  <Button hx-post={`${base}/tidy/ask`} hx-vals={JSON.stringify({ keep: g.rows[0]!.id, drop: r.id })} hx-target="#dialog" hx-swap="innerHTML">
                    <Icon name="merge" size={14} />
                    Merge {r.title}
                  </Button>
                ))}
              </div>
            ))}
          </Box>
        </section>
      ) : null}
      {gaps.length ? (
        <section aria-label="Gaps" class="mt-4 flex flex-col gap-2">
          <Heading>Gaps</Heading>
          <Box>
            {gaps
              .flatMap((g) => g.rows.map((r) => ({ g, r })))
              .map(({ g, r }, i) => (
                <a href={`${base}?sheet=${g.sheetId}&row=${r.id}`} class={cn(rowClass(i), "hover:bg-[#F6F8FB]")}>
                  <span class="flex min-w-0 flex-1 flex-col gap-0.5">
                    <span class="truncate text-[14.5px] font-medium text-ink">{r.title}</span>
                    <span class="text-[13px] text-muted">
                      {g.sheet} · {g.column} is empty
                    </span>
                  </span>
                  <Icon name="chevron-right" size={16} class="shrink-0 text-icon" />
                </a>
              ))}
          </Box>
        </section>
      ) : null}
    </>
  );
}

function MergeDialog({ base, preview, error }: { base: string; preview: MergePreview; error?: string }) {
  return (
    <div x-data="{ open: true }" x-show="open" class="fixed inset-0 z-40 flex items-center justify-center bg-[rgba(15,23,43,.35)]" {...{ "@keydown.escape.window": "open = false" }}>
      <div role="dialog" aria-modal="true" aria-labelledby="merge-title" class="w-[520px] rounded-[12px] border border-line bg-white p-6 text-[15px] text-ink">
        <h2 id="merge-title" class="m-0 text-[18px] font-semibold">
          Merge {preview.drop.title} into {preview.keep.title}
        </h2>
        <p class="mt-2 mb-0 text-muted">
          {preview.keep.title} stays; {preview.drop.title} is deleted.
        </p>
        <ul class="mt-3 mb-0 flex list-disc flex-col gap-1 pl-5">
          {preview.moves.map((m) => (
            <li>
              {m.count} {m.count === 1 ? "row" : "rows"} in {m.where} move to {preview.keep.title}
            </li>
          ))}
          {preview.lines ? (
            <li>
              {preview.lines} {preview.lines === 1 ? "line moves" : "lines move"} to it
            </li>
          ) : null}
          {preview.fills.map((f) => (
            <li>
              {f.column} is filled in: {f.value}
            </li>
          ))}
          {preview.differs.map((x) => (
            <li>
              {x.column} stays {x.keep} (not {x.drop})
            </li>
          ))}
        </ul>
        {error ? <p class="mt-3 mb-0 text-danger">{error}</p> : null}
        <div class="mt-5 flex justify-end gap-2">
          <Button {...{ "@click": "open = false" }}>Cancel</Button>
          <button type="button" class="inline-flex h-9 cursor-pointer items-center rounded-[6px] bg-primary px-3 text-[15px] font-medium text-white hover:bg-primary-hover" hx-post={`${base}/tidy/merge`} hx-vals={JSON.stringify({ keep: preview.keep.id, drop: preview.drop.id })} hx-target="#dialog" hx-swap="innerHTML">
            Merge
          </button>
        </div>
      </div>
    </div>
  );
}

const pairOf = async (c: Ctx) => {
  const form = await c.req.parseBody();
  return { keep: String(form.keep ?? ""), drop: String(form.drop ?? "") };
};

export const tidyRoutes: RouteDef[] = [
  {
    method: "get",
    path: PAGE,
    access: "admin",
    handle: async (c, d) => {
      const key = c.req.param("app")!;
      const app = await asPerson(d.sql, company(c).address, person(c).id, d.now(), async (call) => (await appsFor(call)).find((a) => a.key === key) ?? null);
      if (!app) return c.notFound();
      const shell = await shellFor(c, d);
      const color = shell.apps.find((a) => a.id === key)?.color ?? "currentColor";
      const [duplicates, gaps] = [await findDuplicates(d.sql, ctxOf(c, d), key), await findGaps(d.sql, ctxOf(c, d), key)];
      const base = `/a/${key}`;
      return c.html(
        <Shell shell={shell} title={`${app.file.name} · Duplicates and gaps`}>
          <TopBar title={`${app.file.name} · Duplicates and gaps`} icon={<Icon name={app.file.icon} color={color} />} />
          <div class="flex min-h-0 flex-1 flex-col overflow-auto">
            <div class="mx-auto flex w-full max-w-[820px] flex-col gap-2 px-6 pt-6 pb-10">
              <TidyLists base={base} duplicates={duplicates} gaps={gaps} />
            </div>
          </div>
          <div id="dialog" />
        </Shell>,
      );
    },
  },
  {
    // What a merge does, before it runs.
    method: "post",
    path: `${PAGE}/ask`,
    access: "admin",
    partOf: PAGE,
    handle: async (c, d) => {
      const { keep, drop } = await pairOf(c);
      return c.html(<MergeDialog base={`/a/${c.req.param("app")}`} preview={await previewMerge(d.sql, ctxOf(c, d), keep, drop)} />);
    },
  },
  {
    // Merge: one change set; the page is read again.
    method: "post",
    path: `${PAGE}/merge`,
    access: "admin",
    partOf: PAGE,
    handle: async (c, d) => {
      const base = `/a/${c.req.param("app")}`;
      const { keep, drop } = await pairOf(c);
      try {
        await mergeRows(d.sql, ctxOf(c, d), keep, drop);
      } catch (e) {
        if (!(e instanceof KernelError)) throw e;
        const preview = await previewMerge(d.sql, ctxOf(c, d), keep, drop).catch(() => null);
        if (!preview) return c.html(<p class="text-danger">{e.message}</p>);
        return c.html(<MergeDialog base={base} preview={preview} error={e.errors.join(" ")} />);
      }
      c.header("HX-Redirect", `${base}/tidy`);
      return c.body(null, 200);
    },
  },
];
