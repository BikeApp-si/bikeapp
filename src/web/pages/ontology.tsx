// The Ontology (4e and M34, F12), admins only (the kernel refuses everyone else too): how the company runs, the
// kernel's breakdown of every connection and each app in a sentence, and what is worth a look. Versions lists every
// kept version; ?version=N shows an older one read only. Writing it (prompt 6) and Regenerate come with the AI paths
// (F16); until then the page reads from the app files where nothing was written.
import type { Child } from "hono/jsx";
import { listOntologyVersions, ontologyInput, ontologyLine, ontologyText, ontologyView, pastBanner, pastInput, readOntology, readOntologyVersion, writtenWhen, type OntologyView } from "../../kernel/ontology.ts";
import { Icon, SystemIcon } from "../icons.tsx";
import { cn, Shell, TopBar } from "../kit.tsx";
import { company, person, type Ctx, type Deps, type RouteDef } from "../routes.ts";
import { shellFor } from "./frame.tsx";

const OUTLINED = "inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-[6px] border border-line bg-white px-3 text-[14.5px] font-medium whitespace-nowrap text-ink hover:bg-page";
const P = "m-0 text-[14.5px] leading-[1.7] text-[#1D293D]";

const Heading = ({ icon, children }: { icon: string; children?: Child }) => (
  <h2 class="m-0 flex items-center gap-2 pt-[18px] text-base font-semibold">
    <Icon name={icon} size={16} strokeWidth={2} />
    {children}
  </h2>
);

const Chip = ({ name, icon, color }: { name: string; icon: string; color?: string | undefined }) => (
  <span class="inline-flex h-[30px] items-center gap-1.5 rounded-[8px] border border-line bg-white px-2.5 text-[15px] font-medium whitespace-nowrap">
    <Icon name={icon} size={15} color={color} />
    {name}
  </span>
);

function Body({ view, line, past }: { view: OntologyView; line: string; past?: string }) {
  return (
    <div class="min-h-0 flex-1 overflow-auto px-8">
      <div class="mx-auto flex max-w-[856px] flex-col gap-3 pt-7 pb-6">
        {past ? (
          <div class="flex items-center gap-3.5 rounded-[10px] border border-line bg-[#F8FAFC] px-4 py-3 text-[15px] text-[#1D293D]">
            <Icon name="history" size={15} strokeWidth={2} color="#62748E" />
            <span class="flex-1 leading-[1.5]">{past}</span>
            <a href="/ontology" class={OUTLINED}>
              <Icon name="arrow-left" size={15} strokeWidth={2} />
              Back to current
            </a>
          </div>
        ) : null}
        <div class="text-2xl font-semibold tracking-[-0.015em]">How {view.company} runs</div>
        <div class="text-[15px] text-muted">{line}</div>
        {view.intro ? <p class={P}>{view.intro}</p> : null}
        {view.paragraphs.length ? (
          <>
            <Heading icon="book-open">How it all fits together</Heading>
            <div class="flex flex-col gap-3.5">
              {view.paragraphs.map((text) => (
                <p class={P}>{text}</p>
              ))}
            </div>
          </>
        ) : null}
        {view.connections.length ? (
          <>
            <Heading icon="network">Every connection</Heading>
            <div class="rounded-[10px] border border-line bg-[#FAFBFC] px-4 py-2.5">
              {view.connections.map((c) => (
                <div class="flex items-center gap-2.5 py-[7px]">
                  <Chip name={c.from} icon={c.fromIcon} color={c.fromColor} />
                  <Icon name="arrow-right" size={14} strokeWidth={2} color="#90A1B9" />
                  <Chip name={c.to} icon={c.toIcon} color={c.toColor} />
                  <span class="text-[15.5px] text-muted">{c.phrase}</span>
                </div>
              ))}
              <div class="pt-1.5 pb-0.5 text-sm text-[#90A1B9]">People feeds every app. Each connection starts a row in the next app when a row reaches a step, and both sides record it in the Audit log.</div>
            </div>
          </>
        ) : null}
        <Heading icon="layout-grid">Each app in a sentence</Heading>
        <div class="-mt-3">
          {view.each.map((c) => (
            <div class="flex gap-3.5 border-b border-fill py-3.5">
              <span class="inline-flex size-9 shrink-0 items-center justify-center rounded-[8px] border border-line bg-white">
                <Icon name={c.icon} size={18} color={c.color} />
              </span>
              <div class="flex flex-1 flex-col gap-[3px]">
                <span class="text-[14.5px] font-semibold">{c.name}</span>
                <span class="text-base leading-[1.65] text-[#1D293D]">{c.sentence}</span>
                <span class="text-sm text-[#90A1B9]">{c.meta}</span>
              </div>
            </div>
          ))}
        </div>
        {view.worth.length ? (
          <>
            <Heading icon="eye">Worth a look</Heading>
            <div class="flex flex-col gap-1.5">
              {view.worth.map((w) => (
                <div class="flex gap-2.5 text-base leading-[1.6]">
                  <span class="inline-flex pt-[3px]">
                    <Icon name="triangle-alert" size={16} strokeWidth={2} color="#B45309" />
                  </span>
                  <span>{w}</span>
                </div>
              ))}
            </div>
          </>
        ) : null}
        <Heading icon="clock">Coming soon</Heading>
        <span class="text-base text-muted">Who decides what, from your approval rules</span>
      </div>
    </div>
  );
}

function Versions({ versions, showing }: { versions: { version: number; when: string; what: string }[]; showing: number | null }) {
  const newest = versions[0]?.version;
  return (
    <div class="relative" x-data="{ open: false }" {...{ "@keydown.escape": "open = false", "@click.outside": "open = false" }}>
      <button type="button" class={OUTLINED} aria-haspopup="menu" {...{ "@click": "open = !open", ":aria-expanded": "open" }}>
        <Icon name="history" size={16} strokeWidth={2} />
        Versions
      </button>
      <nav x-cloak x-show="open" aria-label="Versions" class="absolute top-full right-0 z-50 mt-1.5 flex max-h-[420px] w-[430px] flex-col overflow-auto rounded-[10px] border border-line bg-white p-1.5 shadow-[0_8px_24px_rgba(15,23,43,.12)]">
        {versions.map((v) => {
          const on = v.version === showing;
          return (
            <a href={v.version === newest ? "/ontology" : `/ontology?version=${v.version}`} {...(on ? { "aria-current": "page" } : {})} class={cn("flex gap-2.5 rounded-[8px] px-3 py-2.5 hover:bg-page", on && "bg-fill hover:bg-fill")}>
              <span class="w-4 shrink-0 pt-0.5 text-primary">{on ? <Icon name="check" size={15} strokeWidth={2.2} /> : null}</span>
              <span class="flex flex-1 flex-col gap-0.5">
                <span class="text-[15px] font-medium text-ink">
                  Version {v.version}
                  <span class="font-normal text-muted"> · {v.when}</span>
                </span>
                <span class="text-sm leading-[1.45] text-muted">
                  {v.version === newest ? "Current. " : ""}
                  {v.what}
                </span>
              </span>
            </a>
          );
        })}
      </nav>
    </div>
  );
}

// The page's view: the current one, or a kept version read only; null when that version doesn't exist.
async function viewOf(c: Ctx, d: Deps, asked: number | null) {
  const co = company(c);
  const w = { company: co.address, person: person(c).id, now: d.now() };
  const now = d.now();
  const shell = await shellFor(c, d);
  const colors = new Map(shell.apps.map((a) => [a.name, a.color]));
  const input = await ontologyInput(d.sql, w);
  const stored = await readOntology(d.sql, w);
  const versions = (await listOntologyVersions(d.sql, w)).map((v) => ({ version: v.version, when: writtenWhen(v.writtenAt, now, co.timeZone), what: v.what }));
  if (asked !== null && asked !== stored?.version) {
    const kept = await readOntologyVersion(d.sql, w, asked);
    if (!kept) return null;
    const view = ontologyView({ ...input, ...(await pastInput(d.sql, w, kept.read)) }, kept, [], colors);
    return { shell, view, versions, line: ontologyLine(view, now, co.timeZone, undefined, true), past: { version: kept.version, banner: pastBanner(kept.version, kept.writtenAt, view.each.map((x) => x.name), now, co.timeZone) } };
  }
  const view = ontologyView(input, stored, [], colors);
  return { shell, view, versions, line: ontologyLine(view, now, co.timeZone), past: null };
}

const askedOf = (c: Ctx) => {
  const v = c.req.query("version");
  return v !== undefined && /^\d+$/.test(v) ? Number(v) : null;
};

export const ontologyRoutes: RouteDef[] = [
  {
    method: "get",
    path: "/ontology",
    access: "admin",
    handle: async (c, d) => {
      const got = await viewOf(c, d, askedOf(c));
      if (!got) return c.notFound();
      const { shell, view, versions, line, past } = got;
      return c.html(
        <Shell shell={shell} title="Ontology">
          <TopBar title="Ontology" icon={<SystemIcon page="ontology" />}>
            <div class="flex items-center gap-2.5">
              {versions.length ? <Versions versions={versions} showing={past?.version ?? view.version} /> : null}
              <a href={past ? `/ontology/download?version=${past.version}` : "/ontology/download"} class={OUTLINED}>
                <Icon name="download" size={16} strokeWidth={2} />
                {past ? `Download version ${past.version}` : "Download"}
              </a>
            </div>
          </TopBar>
          <Body view={view} line={line} {...(past ? { past: past.banner } : {})} />
        </Shell>,
      );
    },
  },
  {
    method: "get",
    path: "/ontology/download",
    access: "admin",
    partOf: "/ontology",
    handle: async (c, d) => {
      const got = await viewOf(c, d, askedOf(c));
      if (!got) return c.notFound();
      const name = got.past ? `ontology-version-${got.past.version}.txt` : "ontology.txt";
      return c.body(ontologyText(got.view), 200, { "Content-Type": "text/plain; charset=utf-8", "Content-Disposition": `attachment; filename="${name}"` });
    },
  },
];
