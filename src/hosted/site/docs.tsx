// bikeapp.si/docs and /docs/<page> (E1; F17): written from the Bike guide by a fixed template (../docs/pages.ts), so
// built once. Bike 1's layout (docs-page.tsx), on white under the header's black strip: on the left the pages in groups,
// the one you're on in the accent colour, the list scrolling on its own; in the column an eyebrow naming the group, a
// large title, a lead, the page's blocks and a card for the next page. On a phone the list folds into one line above
// the page.
import { NotFoundCard } from "../../web/pages/frame.tsx";
import type { RouteDef } from "../../web/routes.ts";
import { docPages, GROUPS, type Block, type DocPage } from "../docs/pages.ts";
import { DIM, HeaderStrip, LINK, PANEL, Shot, SitePage, SOFT } from "./chrome.tsx";
import { DOC_SHOTS, shots } from "./shots.ts";

let built: DocPage[] | null = null;
const pages = () => (built ??= docPages());

const LINE = "#E3E6EA";

// What inline styles can't say: the list beside the page on a wide screen, folded above it on a phone.
const CSS = `.docs-side{position:sticky;top:0;align-self:flex-start;height:100vh;width:248px;flex-shrink:0;overflow-y:auto;border-right:1px solid ${LINE};padding:40px 0 24px;box-sizing:border-box}
.docs-fold{display:none}
.docs-fold summary{list-style:none}.docs-fold summary::-webkit-details-marker{display:none}
.docs-fold[open] .docs-chevron{transform:rotate(180deg)}
.docs-page{padding-top:56px;padding-bottom:80px}
.docs-next{min-width:300px}
@media (max-width:767px){.docs-side{display:none}.docs-fold{display:block}.docs-page{padding-top:20px;padding-bottom:48px}.docs-h1{font-size:36px!important}.docs-next{min-width:0;flex:1}}`;

export function DocsPage({ pages, page }: { pages: DocPage[]; page: DocPage }) {
  const next = pages[pages.indexOf(page) + 1];
  return (
    <SitePage title={`${page.title} · Bike docs`} description={page.lead}>
      <style dangerouslySetInnerHTML={{ __html: CSS }} />
      <HeaderStrip />
      <div style="max-width:1280px;margin:0 auto;display:flex;gap:64px;padding:0 24px">
        <nav aria-label="Docs" class="docs-side">
          <PageList pages={pages} page={page} />
        </nav>
        <main class="docs-page" style="min-width:0;max-width:760px;flex:1">
          <details class="docs-fold" style={`margin-bottom:28px;border:1px solid ${LINE};border-radius:8px`}>
            <summary style={`display:flex;cursor:pointer;align-items:center;justify-content:space-between;gap:12px;padding:10px 14px;font-size:15px;color:${SOFT}`}>
              <span style="min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">
                {page.group} · <span style="font-weight:500;color:#0F172B">{page.title}</span>
              </span>
              <svg class="docs-chevron" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke={DIM} stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="flex-shrink:0">
                <path d="m6 9 6 6 6-6"></path>
              </svg>
            </summary>
            <div style={`border-top:1px solid ${LINE};padding:16px 14px 4px`}>
              <PageList pages={pages} page={page} />
            </div>
          </details>

          <p style={`margin:0 0 12px;font-size:14px;font-weight:600;color:${LINK}`}>{page.group}</p>
          <h1 class="docs-h1" style="margin:0 0 18px;font-size:48px;line-height:1.1;font-weight:700;letter-spacing:-.035em;color:#0F172B">
            {page.title}
          </h1>
          <p style={`margin:0 0 36px;font-size:20px;line-height:1.55;color:${DIM}`}>{page.lead}</p>
          {(DOC_SHOTS[page.slug] ? shots(...DOC_SHOTS[page.slug]!) : []).map((sh) => (
            <div style="margin:0 0 32px">
              <Shot {...sh} />
            </div>
          ))}
          <div class="prose" style={`font-size:17px;line-height:1.7;color:${SOFT}`}>
            {page.blocks.map((b) => (
              <DocBlock block={b} />
            ))}
          </div>

          {next ? (
            <div style={`margin-top:56px;display:flex;justify-content:flex-end;border-top:1px solid ${LINE};padding-top:32px`}>
              <a href={`/docs/${next.slug}`} class="card docs-next" style={`display:block;padding:18px 22px;text-align:right;border:1px solid ${LINE};border-radius:10px;background:${PANEL}`}>
                <span style="display:block;font-size:17px;font-weight:600;color:#0F172B">{next.title}</span>
                <span style={`display:block;margin-top:4px;font-size:15px;color:${LINK}`}>Next ›</span>
              </a>
            </div>
          ) : null}
        </main>
      </div>
    </SitePage>
  );
}

function PageList({ pages, page }: { pages: DocPage[]; page: DocPage }) {
  return (
    <>
      {GROUPS.map((g) => (
        <div style="margin-bottom:22px">
          <p style="margin:0 0 6px;font-size:14px;font-weight:600;color:#0F172B">{g}</p>
          {pages
            .filter((x) => x.group === g)
            .map((x) => (
              <a
                href={`/docs/${x.slug}`}
                aria-current={x === page ? "page" : undefined}
                style={`display:block;padding:5px 0;font-size:14.5px;line-height:1.4;${x === page ? `font-weight:500;color:${LINK}` : `color:${DIM}`}`}
              >
                {x.title}
              </a>
            ))}
        </div>
      ))}
    </>
  );
}

const UNDERLINE = "text-decoration:underline;text-decoration-color:#BBDDFF;text-underline-offset:3px";

// A doc's words with `code`, **bold** and [links](…) drawn (the self-host pages' Markdown, O5b); the guide's own
// pages hold none of them, so their words show as written.
function Inline({ text }: { text: string }) {
  const parts = text.split(/(`[^`]+`|\*\*[^*]+\*\*|\[[^\]]+\]\([^)]+\))/g);
  return (
    <>
      {parts.map((x) => {
        if (x.startsWith("`") && x.endsWith("`"))
          return (
            <code class="mono" style="padding:2px 6px;border-radius:5px;background:#F1F5F9;font-size:.88em;color:#0F172B">
              {x.slice(1, -1)}
            </code>
          );
        if (x.startsWith("**") && x.endsWith("**")) return <strong style="font-weight:600;color:#0F172B">{x.slice(2, -2)}</strong>;
        const a = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(x);
        if (a) return <a href={a[2]!} style={UNDERLINE}>{a[1]}</a>;
        return x;
      })}
    </>
  );
}

export function DocBlock({ block: b }: { block: Block }) {
  switch (b.kind) {
    case "p":
      return (
        <p style="margin:0 0 16px">
          <Inline text={b.text} />
        </p>
      );
    case "code":
      return (
        <pre class="mono" style={`margin:20px 0;overflow-x:auto;padding:16px 18px;border:1px solid ${LINE};border-radius:10px;background:${PANEL};font-size:14px;line-height:1.6;color:#0F172B`}>
          <code>{b.text}</code>
        </pre>
      );
    case "h2":
      return <h2 style="margin:44px 0 12px;font-size:26px;line-height:1.25;font-weight:600;letter-spacing:-.02em;color:#0F172B">{b.text}</h2>;
    case "list": {
      const items = b.items.map((x) => (
        <li style="margin-bottom:8px">
          <Inline text={x} />
        </li>
      ));
      return b.ordered ? (
        <ol start={b.start} style="margin:0 0 16px;padding-left:22px">
          {items}
        </ol>
      ) : (
        <ul style="margin:0 0 16px;padding-left:22px">{items}</ul>
      );
    }
    case "quote":
      return <blockquote style={`margin:24px 0;border-left:3px solid #E3E6EA;padding:2px 0 2px 20px;color:${DIM}`}>{b.text}</blockquote>;
    case "callout":
      return (
        <div style="margin:28px 0;display:flex;gap:12px;padding:16px 18px;border:1px solid #BBDDFF;border-radius:10px;background:#EFF7FF;font-size:16px;line-height:1.6;color:#0F172B">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke={LINK} stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="margin-top:3px;flex-shrink:0">
            <circle cx="12" cy="12" r="10"></circle>
            <path d="M12 16v-4"></path>
            <path d="M12 8h.01"></path>
          </svg>
          <p style="margin:0">
            <Inline text={b.text} />
          </p>
        </div>
      );
  }
}

export const docsRoutes: RouteDef[] = [
  // bikeapp.si/docs opens on its first page.
  { method: "get", path: "/docs", access: "root", handle: (c) => c.redirect(`/docs/${pages()[0]!.slug}`, 307) },
  {
    method: "get",
    path: "/docs/:page",
    access: "root",
    handle: (c) => {
      const page = pages().find((p) => p.slug === c.req.param("page"));
      if (!page) return c.html(<NotFoundCard home={{ href: "/", label: "Go to bikeapp.si" }} />, 404);
      return c.html(<DocsPage pages={pages()} page={page} />);
    },
  },
];
