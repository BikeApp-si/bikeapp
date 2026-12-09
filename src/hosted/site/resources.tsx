// /changelog, /roadmap and /faq (content/resources.ts), in the site's look.
import type { RouteDef } from "../../web/routes.ts";
import { FAQ, RELEASES, ROADMAP } from "./content/resources.ts";
import { Band, Card, DIM, Heading, LINK, PageIntro, SECOND, SOFT, SitePage, StartFreeCta } from "./chrome.tsx";
import { LinkCards } from "./topic.tsx";

const LINE = "#E3E6EA";

function ChangelogPage() {
  return (
    <SitePage title="Changelog · Bike" description="What changed in Bike, release by release.">
      <main>
        <PageIntro
          eyebrow="Changelog"
          title={
            <>
              What changed, <span style={SECOND}>release by release</span>
            </>
          }
        >
          Bike’s releases, newest first. The open-source Bike’s releases are on GitHub too.
        </PageIntro>
        <Band width={880} style="padding-top:64px">
          {RELEASES.map((r) => (
            <article id={`v${r.version.replace(/[^0-9.]/g, "")}`} style={`padding:32px 0;border-top:1px solid ${LINE}`}>
              <div style="display:flex;flex-wrap:wrap;align-items:baseline;gap:12px">
                <span class="mono" style={`padding:3px 10px;border:1px solid #BBDDFF;border-radius:999px;font-size:13px;color:${LINK}`}>
                  {r.version}
                </span>
                <span style={`font-size:15px;color:${DIM}`}>{r.date}</span>
              </div>
              <h2 style="margin:14px 0 0;font-size:26px;line-height:1.25;font-weight:700;letter-spacing:-.02em;color:#0F172B">{r.title}</h2>
              <ul style={`margin:14px 0 0;padding-left:22px;font-size:16.5px;line-height:1.65;color:${SOFT}`}>
                {r.items.map((x) => (
                  <li style="margin-bottom:6px">{x}</li>
                ))}
              </ul>
            </article>
          ))}
        </Band>
        <StartFreeCta />
      </main>
    </SitePage>
  );
}

function RoadmapPage() {
  return (
    <SitePage title="Roadmap · Bike" description="What comes next in Bike, and what doesn’t yet.">
      <main>
        <PageIntro
          eyebrow="Roadmap"
          title={
            <>
              What comes next, <span style={SECOND}>and what doesn’t yet</span>
            </>
          }
        >
          Where Bike is going, in order. No dates: a thing moves up when it’s ready, and this page changes with it.
        </PageIntro>
        {ROADMAP.map((stage, i) => (
          <div style={i ? `border-top:1px solid ${LINE}` : ""}>
            <Band>
              <Heading label={stage.label} title={stage.label === "Not scheduled yet" ? "Asked for," : stage.label === "Now" ? "Being built" : stage.label === "Next" ? "Up next" : "After that"} second={stage.label === "Not scheduled yet" ? "not planned yet" : undefined} />
              <div style="margin-top:24px;display:grid;gap:16px;grid-template-columns:repeat(auto-fit,minmax(260px,1fr))">
                {stage.items.map(([title, text]) => (
                  <Card>
                    <h3 style="margin:0;font-size:18px;font-weight:600;color:#0F172B">{title}</h3>
                    {text ? <p style={`margin:10px 0 0;font-size:15.5px;line-height:1.6;color:${SOFT}`}>{text}</p> : null}
                  </Card>
                ))}
              </div>
            </Band>
          </div>
        ))}
        <div style={`border-top:1px solid ${LINE}`}>
          <Band>
            <Heading label="Keep reading" title="Where to go next" />
            <div style="margin-top:24px">
              <LinkCards hrefs={["/changelog", "/compare", "/contact"]} />
            </div>
          </Band>
        </div>
        <StartFreeCta />
      </main>
    </SitePage>
  );
}

function FaqPage() {
  return (
    <SitePage title="FAQ · Bike" description="Short answers to common questions about Bike.">
      <main>
        <PageIntro
          eyebrow="FAQ"
          title={
            <>
              Questions, <span style={SECOND}>answered</span>
            </>
          }
        >
          Short answers to what people ask most. Something missing? Write to us.
        </PageIntro>
        <Band width={880} style="padding-top:64px">
          {FAQ.map((g) => (
            <section style="margin-bottom:40px">
              <h2 style={`margin:0 0 8px;font-size:15px;font-weight:600;color:${LINK}`}>{g.group}</h2>
              {g.items.map(([q, a]) => (
                <details style={`border-top:1px solid ${LINE};padding:18px 0`}>
                  <summary style="cursor:pointer;font-size:18px;font-weight:600;color:#0F172B">{q}</summary>
                  <p style={`margin:12px 0 0;font-size:16.5px;line-height:1.65;color:${SOFT}`}>{a}</p>
                </details>
              ))}
            </section>
          ))}
          <p style={`font-size:16px;color:${SOFT}`}>
            Still have a question? <a href="/contact">Contact us</a>, or read <a href="/docs">the docs</a>.
          </p>
        </Band>
        <StartFreeCta />
      </main>
    </SitePage>
  );
}

export const resourceRoutes: RouteDef[] = [
  { method: "get", path: "/changelog", access: "root", handle: (c) => c.html(<ChangelogPage />) },
  { method: "get", path: "/roadmap", access: "root", handle: (c) => c.html(<RoadmapPage />) },
  { method: "get", path: "/faq", access: "root", handle: (c) => c.html(<FaqPage />) },
];
