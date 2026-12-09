// A topic page (content/topic.ts): the product's parts, the solutions, open source, compare and about, all drawn the
// same way in the site's look: the opening, a picture, its sections (paragraphs, lists, numbered steps, a quote, a grid
// of cards), the pages it leads to, and Start free. The two hubs, /product and /solutions, are grids of their topics.
import type { RouteDef } from "../../web/routes.ts";
import { ABOUT, COMPARE, OPEN_SOURCE, REPO } from "./content/company.ts";
import { PRODUCT } from "./content/product.ts";
import { SOLUTIONS } from "./content/solutions.ts";
import type { Section, Topic } from "./content/topic.ts";
import { Band, Card, DIM, Heading, LINK, PageIntro, Para, SECOND, SOFT, Shot, ShotGrid, SitePage, StartFreeCta } from "./chrome.tsx";
import { type ShotName, shots, TOPIC_SHOTS } from "./shots.ts";
import { NAV } from "./nav.ts";

// A page's name and line wherever the site's map names it; the repository and a docs page by their own names.
export function linkFor(href: string): { label: string; text?: string } {
  if (href === REPO) return { label: "Bike on GitHub", text: "The code, the install folder and every release" };
  if (href.startsWith("/docs/")) return { label: "Read the docs", text: "How to do it, step by step" };
  if (href.startsWith("/gallery/")) return { label: "See the app set", text: "Every app in it, question by question" };
  for (const g of NAV) for (const l of g.links) if (l.href === href) return l;
  throw new Error(`No page ${href} in the site's map`);
}

function SectionBand({ s, i }: { s: Section; i: number }) {
  return (
    <div style={i ? "border-top:1px solid #E3E6EA" : ""}>
      <Band>
        <Heading label={s.label} title={s.title} second={s.second} />
        {s.quote ? (
          <blockquote style={`margin:24px 0 0;max-width:760px;border-left:3px solid ${LINK};padding:6px 0 6px 20px;font-size:19px;line-height:1.55;color:#0F172B`}>“{s.quote}”</blockquote>
        ) : null}
        {(s.paras ?? []).map((p) => (
          <Para>{p}</Para>
        ))}
        {s.points ? (
          <ul style="margin:24px 0 0;padding:0;list-style:none;display:grid;gap:10px;max-width:860px">
            {s.points.map((p) => (
              <li style={`display:flex;gap:12px;padding-bottom:10px;border-bottom:1px solid #E3E6EA;font-size:16.5px;line-height:1.55;color:${SOFT}`}>
                <span aria-hidden="true" style={`color:${LINK}`}>
                  ✓
                </span>
                <span>{p}</span>
              </li>
            ))}
          </ul>
        ) : null}
        {s.steps ? (
          <ol style="margin:28px 0 0;padding:0;list-style:none;display:grid;gap:14px;max-width:860px">
            {s.steps.map(([title, text], n) => (
              <li style="display:flex;gap:18px;align-items:flex-start">
                <span class="mono" style={`flex-shrink:0;width:34px;height:34px;display:inline-flex;align-items:center;justify-content:center;border-radius:50%;border:1px solid #BBDDFF;color:${LINK};font-size:14px`}>
                  {n + 1}
                </span>
                <div>
                  <div style="font-size:18px;font-weight:600;color:#0F172B">{title}</div>
                  <p style={`margin:6px 0 0;font-size:16px;line-height:1.6;color:${SOFT}`}>{text}</p>
                </div>
              </li>
            ))}
          </ol>
        ) : null}
        {s.cards ? (
          <div style="margin-top:28px;display:grid;gap:16px;grid-template-columns:repeat(auto-fit,minmax(250px,1fr))">
            {s.cards.map(([title, text]) => (
              <Card>
                <h3 style="margin:0;font-size:18px;font-weight:600;color:#0F172B">{title}</h3>
                <p style={`margin:10px 0 0;font-size:15.5px;line-height:1.6;color:${SOFT}`}>{text}</p>
              </Card>
            ))}
          </div>
        ) : null}
        {s.shot ? (
          <div style="margin-top:32px">
            <Shot {...s.shot} />
          </div>
        ) : null}
      </Band>
    </div>
  );
}

// Cards leading to other pages: a name, its line, and an arrow.
export function LinkCards({ hrefs }: { hrefs: string[] }) {
  return (
    <div style="display:grid;gap:16px;grid-template-columns:repeat(auto-fit,minmax(240px,1fr))">
      {hrefs.map((href) => {
        const l = linkFor(href);
        return (
          <a href={href} class="card" style="display:block;padding:22px;border:1px solid #E3E6EA;border-radius:14px;background:#FFFFFF">
            <span style="display:block;font-size:17px;font-weight:600;color:#0F172B">{l.label} →</span>
            {l.text ? <span style={`display:block;margin-top:6px;font-size:15px;line-height:1.5;color:${DIM}`}>{l.text}</span> : null}
          </a>
        );
      })}
    </div>
  );
}

export function TopicPage({ t }: { t: Topic }) {
  const related = t.docs && !t.related.includes(`/docs/${t.docs}`) ? [...t.related, `/docs/${t.docs}`] : t.related;
  return (
    <SitePage title={`${t.nav} · Bike`} description={t.summary}>
      <main>
        <PageIntro
          eyebrow={t.eyebrow}
          title={
            <>
              {t.title}
              {t.second ? (
                <>
                  {" "}
                  <span style={SECOND}>{t.second}</span>
                </>
              ) : null}
            </>
          }
        >
          {t.lead}
        </PageIntro>
        {t.shot ? (
          <Band width={1088} style="padding-top:64px">
            <Shot {...t.shot} />
          </Band>
        ) : null}
        {t.sections.map((s, i) => (
          <SectionBand s={s} i={i} />
        ))}
        {TOPIC_SHOTS[t.path] ? (
          <div style="border-top:1px solid #E3E6EA">
            <Band>
              <Heading label="In the app" title="How it looks in Bike" />
              <div style="margin-top:32px">
                <ShotGrid items={shots(...TOPIC_SHOTS[t.path]!)} />
              </div>
            </Band>
          </div>
        ) : null}
        <div style="border-top:1px solid #E3E6EA">
          <Band>
            <Heading label="Keep reading" title="Where to go next" />
            <div style="margin-top:24px">
              <LinkCards hrefs={related} />
            </div>
          </Band>
        </div>
        <StartFreeCta />
      </main>
    </SitePage>
  );
}

// /product and /solutions: a short opening and a card for each topic.
function HubPage({ title, second, eyebrow, lead, topics, extra, pics }: { title: string; second: string; eyebrow: string; lead: string; topics: Topic[]; extra: string[]; pics: ShotName[] }) {
  return (
    <SitePage title={`${eyebrow} · Bike`} description={lead}>
      <main>
        <PageIntro
          eyebrow={eyebrow}
          title={
            <>
              {title} <span style={SECOND}>{second}</span>
            </>
          }
        >
          {lead}
        </PageIntro>
        <Band style="padding-top:64px">
          <LinkCards hrefs={[...topics.map((t) => t.path), ...extra]} />
        </Band>
        <div style="border-top:1px solid #E3E6EA">
          <Band>
            <Heading label="In the app" title="In Bike, and from your own AI" />
            <div style="margin-top:32px">
              <ShotGrid items={shots(...pics)} />
            </div>
          </Band>
        </div>
        <StartFreeCta />
      </main>
    </SitePage>
  );
}

const page = (t: Topic): RouteDef => ({ method: "get", path: t.path, access: "root", handle: (c) => c.html(<TopicPage t={t} />) });

export const ALL_TOPICS: Topic[] = [...PRODUCT, ...SOLUTIONS, OPEN_SOURCE, COMPARE, ABOUT];

export const topicRoutes: RouteDef[] = [
  {
    method: "get",
    path: "/product",
    access: "root",
    handle: (c) =>
      c.html(
        <HubPage
          eyebrow="Product"
          title="One system,"
          second="built from how you work"
          lead="Bike builds your company’s apps from your documents, changes them in plain words, and runs them by point and click. The AI proposes; Bike checks every change, runs every rule and works out every number."
          topics={PRODUCT}
          extra={["/features", "/how-it-works"]}
          pics={["customize", "ccCustomize", "table", "ccDaily"]}
        />,
      ),
  },
  {
    method: "get",
    path: "/solutions",
    access: "root",
    handle: (c) =>
      c.html(
        <HubPage
          eyebrow="Solutions"
          title="For every team,"
          second="and every kind of company"
          lead="Bike isn’t a set of fixed modules: it builds the apps each team needs from how that team already works. Here is how finance, operations, people and sales teams could run on it, and the ready app sets for firms and schools."
          topics={SOLUTIONS}
          extra={["/apps"]}
          pics={["ccPlan", "ccImport", "trialBalance", "hiring"]}
        />,
      ),
  },
  ...ALL_TOPICS.map(page),
];
