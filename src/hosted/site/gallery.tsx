// The gallery on bikeapp.si (G2, g2-a and g2-b; Bike 1's hosted/components/landing/gallery-pages.tsx): the listed app
// sets, and each set's page with every app's plain text, drawn from the same files and templates as what gets added.
// No sample rows: a set is added empty. With no listed set there's no gallery: /gallery is a 404.
import type { TextSection } from "../../kernel/customize/text.ts";
import { capColor } from "../../lib/cap-colors.ts";
import { Icon } from "../../web/icons.tsx";
import { NotFoundCard } from "../../web/pages/frame.tsx";
import type { Ctx, RouteDef } from "../../web/routes.ts";
import type { AppSet } from "../gallery/format.ts";
import { listedSet, listedSets } from "../gallery/list.ts";
import { setText, type SetAppText } from "../gallery/text.ts";
import { Band, DIM, LINK, PageIntro, PANEL, SECOND, SitePage, SOFT, StartFreeCta } from "./chrome.tsx";

const LABEL = `font-size:13.5px;font-weight:500;letter-spacing:.08em;text-transform:uppercase;color:${LINK}`;
const LINE = "#E3E6EA";

// G3: a set that's new carries this beside its name.
export function BetaTag() {
  return <span style="display:inline-flex;align-items:center;height:22px;padding:0 8px;border-radius:6px;background:rgba(251,146,60,.16);color:#FDBA74;font-size:13px;font-weight:500">Beta</span>;
}

// An app's icon in its colour, in a small dark square.
function CapIconBox({ name, color }: { name: string; color?: string | undefined }) {
  return (
    <span style={`display:inline-flex;flex-shrink:0;align-items:center;justify-content:center;width:32px;height:32px;border-radius:8px;border:1px solid ${LINE};background:${PANEL}`}>
      <Icon name={name} size={18} strokeWidth={2} color={color ?? "#0F172B"} />
    </span>
  );
}

const icons = (apps: SetAppText[]) => apps.map((a) => <CapIconBox name={a.icon} color={capColor(a.color)} />);

// An app's plain text as the gallery shows it: the same sections a plan and Customize read, headings in bold.
// "Coming soon" is left out: it's the same for every app. "Changed in Ontology › Company rules." only reads inside
// Bike, so the public page leaves it out too.
function TextSections({ sections }: { sections: TextSection[] }) {
  return (
    <div style={`font-size:16px;line-height:1.75;color:${SOFT}`}>
      {sections
        .filter((s) => s.heading !== "Coming soon")
        .map((s) => (
          <div>
            <div style="padding-top:12px;font-weight:600;color:#0F172B">{s.heading}</div>
            {s.lines
              .filter((l) => !l.startsWith("Changed in Ontology"))
              .map((l) => (
                <div style={s.muted ? `color:${DIM}` : ""}>{l}</div>
              ))}
          </div>
        ))}
    </div>
  );
}

export function GalleryIndex({ sets }: { sets: { set: AppSet; apps: SetAppText[] }[] }) {
  return (
    <SitePage title="App sets · Bike" description="Ready-made apps for one kind of company, written with people from that industry. Pick the apps, say who does what, and change anything in plain words.">
      <main>
        <PageIntro
          eyebrow="App sets"
          title={
            <>
              Ready-made apps for your kind of company. <span style={SECOND}>Yours to change.</span>
            </>
          }
        >
          Pick a set, choose the apps you need and say who does what. Every app below is exactly what gets added, and you change it in plain words like anything you build in Bike. [Adding a set from Home: coming]
        </PageIntro>
        <Band width={1120} style="padding-bottom:112px">
          <div style={LABEL}>App sets</div>
          <h2 style="margin:10px 0 0;font-size:36px;font-weight:600;letter-spacing:-.025em;color:#0F172B">Ready the day you add them</h2>
          <p style={`margin:14px 0 0;max-width:720px;font-size:17px;line-height:1.6;color:${SOFT}`}>
            Each set is every app one kind of company needs, written by the Bike team with people from that industry. You pick the apps, say who does what, and change anything in plain words after.
          </p>
          <div style="margin-top:40px;display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,440px),1fr));gap:20px">
            {sets.map(({ set, apps }) => (
              <a href={`/gallery/${set.key}`} class="card" style={`display:flex;flex-direction:column;gap:14px;padding:24px;border:1px solid ${LINE};border-radius:14px;background:${PANEL};color:#0F172B`}>
                <span style="display:flex;gap:6px">{icons(apps)}</span>
                <span style="display:flex;align-items:center;gap:8px;font-size:20px;font-weight:600;color:#0F172B">
                  {set.name}
                  {set.beta ? <BetaTag /> : null}
                </span>
                <span style={`font-size:16px;line-height:1.55;color:${SOFT}`}>{[set.tagline, set.description].filter(Boolean).join(". ")}</span>
                <span style="display:flex;flex-wrap:wrap;gap:6px">
                  {apps.map((a) => (
                    <span style={`display:inline-flex;align-items:center;height:26px;padding:0 10px;border:1px solid ${LINE};border-radius:6px;font-size:14px;color:${SOFT}`}>{a.name}</span>
                  ))}
                </span>
                <span style={`font-size:15px;font-weight:500;color:${LINK}`}>See what’s in it →</span>
              </a>
            ))}
          </div>
        </Band>
        <StartFreeCta />
      </main>
    </SitePage>
  );
}

const H = "margin:0;font-size:24px;font-weight:600;letter-spacing:-.015em;color:#0F172B";
const NAV_LINK = `display:flex;align-items:center;gap:10px;padding:4px 0;color:${SOFT}`;

export function GallerySet({ set, apps }: { set: AppSet; apps: SetAppText[] }) {
  const [first, ...rest] = (set.tagline ?? set.name).split(" ");
  const half = Math.ceil(rest.length / 2);
  return (
    <SitePage title={`${set.tagline ?? set.name} · Bike`} description={set.description}>
      <main>
        <PageIntro
          eyebrow={`App set · ${set.name}${set.beta ? " · Beta" : ""}`}
          title={
            <>
              {[first, ...rest.slice(0, half)].join(" ")} <span style={SECOND}>{rest.slice(half).join(" ")}</span>
            </>
          }
        >
          {set.description} Adding it uses no AI: the same set gives every company the same apps.
          {set.beta ? ` It’s in beta: it’s new, so expect it to change as ${set.usedBy ?? "companies"} use it, and tell us what’s missing.` : null}
        </PageIntro>
        <Band width={1120} style="padding-bottom:112px;display:flex;flex-wrap:wrap;gap:64px">
          <nav aria-label="In this set" style="position:sticky;top:24px;align-self:flex-start;flex:0 1 240px;display:flex;flex-direction:column;gap:4px;font-size:15px">
            <div style={`${LABEL};margin-bottom:8px`}>In this set</div>
            {apps.map((a) => (
              <a href={`#${a.key}`} style={NAV_LINK}>
                <span style="display:inline-flex;transform:scale(.8);transform-origin:left">
                  <CapIconBox name={a.icon} color={capColor(a.color)} />
                </span>
                {a.name}
              </a>
            ))}
            {set.slots.length ? (
              <a href="#who" style={`padding:6px 0;color:${SOFT}`}>
                Who does what
              </a>
            ) : null}
            {set.expects || set.leavesOut.length ? (
              <a href="#leaves-out" style={`padding:6px 0;color:${SOFT}`}>
                What it leaves out
              </a>
            ) : null}
          </nav>
          <div style="flex:1 1 480px;min-width:0;display:flex;flex-direction:column;gap:48px">
            {apps.map((a) => (
              <article id={a.key} aria-label={a.name} style="scroll-margin-top:96px">
                <div style={`display:flex;align-items:center;gap:12px;padding-bottom:8px;border-bottom:1px solid ${LINE}`}>
                  <CapIconBox name={a.icon} color={capColor(a.color)} />
                  <div>
                    <h2 style={H}>{a.name}</h2>
                    {a.description ? <div style={`font-size:16px;color:${DIM}`}>{a.description}</div> : null}
                  </div>
                </div>
                <TextSections sections={a.sections} />
              </article>
            ))}
            {set.slots.length ? (
              <div id="who" style="scroll-margin-top:96px">
                <h2 style={H}>Who does what</h2>
                <div style="margin-top:12px">
                  {set.slots.map((s) => (
                    <div style={`display:flex;flex-wrap:wrap;gap:4px 16px;padding:12px 0;border-top:1px solid ${LINE};font-size:16px`}>
                      <span style="flex:0 0 160px;font-weight:600;color:#0F172B">{s.name}</span>
                      <span style={`flex:1 1 280px;color:${SOFT}`}>
                        {s.does ? `${s.does} ` : ""}You pick who, from your people.
                        {s.titles.length ? ` Bike suggests people whose job title is ${s.titles.map((t) => `“${t}”`).join(" or ")}.` : ""}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            ) : null}
            {set.expects || set.leavesOut.length ? (
              <div id="leaves-out" style="scroll-margin-top:96px">
                <h2 style={H}>What it expects, and what it leaves out</h2>
                <div style={`margin-top:12px;font-size:16px;line-height:1.75;color:${SOFT}`}>
                  {set.expects ? <div>{set.expects}</div> : null}
                  {set.leavesOut.map((l) => (
                    <div>{l}</div>
                  ))}
                </div>
              </div>
            ) : null}
          </div>
        </Band>
        <StartFreeCta />
      </main>
    </SitePage>
  );
}

const notFound = (c: Ctx) => c.html(<NotFoundCard home={{ href: "/", label: "Go to bikeapp.si" }} />, 404);

export const galleryPageRoutes: RouteDef[] = [
  {
    method: "get",
    path: "/gallery",
    access: "root",
    handle: (c) => {
      const sets = listedSets();
      if (!sets.length) return notFound(c);
      return c.html(<GalleryIndex sets={sets.map((set) => ({ set, apps: setText(set) }))} />);
    },
  },
  {
    method: "get",
    path: "/gallery/:set",
    access: "root",
    handle: (c) => {
      const set = listedSet(c.req.param("set") ?? "");
      if (!set) return notFound(c);
      return c.html(<GallerySet set={set} apps={setText(set)} />);
    },
  },
];
