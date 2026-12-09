// bikeapp.si/blog: posts written as Markdown in site/blog/*.md, each with a few lines on top (date, series, title),
// shown from their date on (India's date), so posts written ahead appear on their day without a deploy. Four series:
// a feature of Bike, the history of ERP, the stack behind Bike, and setting Bike up for an industry. A line that is
// only ![words](file.jpg) is a real screenshot from site/files, drawn as the site's other screenshots; a line that
// starts with > is something a person types. A file named blog-… is a figure drawn for the post (blog-art.ts), and
// ![words](file "source") gives a picture its source line. Each post has its banner and social card (blog-images.ts).
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { RouteDef } from "../../web/routes.ts";
import { markdownBlocks } from "../docs/markdown.ts";
import type { Block } from "../docs/pages.ts";
import { DIM, INK, LINE, LINK, PageIntro, Shot, SitePage, SOFT, StartFreeCta } from "./chrome.tsx";
import { DocBlock } from "./docs.tsx";
import { siteNotFound } from "./not-found.tsx";

export const SERIES = {
  feature: "Feature of the day",
  history: "The history of ERP",
  stack: "The stack behind Bike",
  industry: "Bike for an industry",
} as const;
export type Series = keyof typeof SERIES;

type Part = Block | { kind: "shot"; src: string; alt: string; source?: string };
export type Post = { slug: string; date: string; series: Series; title: string; lead: string; parts: Part[]; minutes: number };

const DIR = fileURLToPath(new URL("./blog/", import.meta.url));

// One post from its file: "key: value" lines, a blank line, then Markdown with its # title.
export function parsePost(slug: string, text: string): Post {
  const [head, ...rest] = text.split(/\n\n/);
  const meta = Object.fromEntries(head!.split("\n").map((l) => [l.slice(0, l.indexOf(":")).trim(), l.slice(l.indexOf(":") + 1).trim()]));
  if (!/^\d{4}-\d{2}-\d{2}$/.test(meta.date ?? "")) throw new Error(`${slug}: no date`);
  if (!(meta.series! in SERIES)) throw new Error(`${slug}: no series`);
  const md = rest.join("\n\n");
  const parts: Part[] = [];
  let title = "";
  let lead = "";
  for (const chunk of md.split(/^(!\[[^\]]*\]\([^)]+\)|> .*)$/m)) {
    const img = /^!\[([^\]]*)\]\(([^)\s]+)(?: "([^"]*)")?\)$/.exec(chunk);
    if (img) {
      parts.push({ kind: "shot", alt: img[1]!, src: img[2]!, ...(img[3] ? { source: img[3] } : {}) });
      continue;
    }
    if (chunk.startsWith("> ")) {
      parts.push({ kind: "quote", text: chunk.slice(2).trim() });
      continue;
    }
    const p = markdownBlocks(chunk);
    if (p.title && !title) title = p.title;
    if (!lead && p.lead) lead = p.lead;
    else if (p.lead) parts.push({ kind: "p", text: p.lead });
    parts.push(...p.blocks);
  }
  const words = md.split(/\s+/).length;
  return { slug, date: meta.date!, series: meta.series as Series, title, lead, parts, minutes: Math.max(1, Math.round(words / 230)) };
}

let all: Post[] | null = null;
export const allPosts = () =>
  (all ??= readdirSync(DIR)
    .filter((f) => f.endsWith(".md"))
    .map((f) => parsePost(f.replace(/\.md$/, ""), readFileSync(DIR + f, "utf8")))
    .sort((a, b) => (a.date === b.date ? a.slug.localeCompare(b.slug) : b.date.localeCompare(a.date))));

// Today in India, where Bike is made: a post shows from the start of its day there.
export const today = (now = new Date()) => new Date(now.getTime() + 330 * 60_000).toISOString().slice(0, 10);
export const publishedPosts = (now = new Date()) => allPosts().filter((p) => p.date <= today(now));

export const banner = (slug: string) => `blog-${slug}.jpg`;
export const socialCard = (slug: string) => `blog-${slug}-og.png`;
const anchor = (t: string) => t.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

const longDate = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

function PostCard({ p }: { p: Post }) {
  return (
    <a href={`/blog/${p.slug}`} class="card" style={`display:flex;flex-direction:column;gap:10px;padding:0 0 24px;overflow:hidden;border:1px solid ${LINE};border-radius:14px;background:#FFFFFF`}>
      <img src={`/site/${banner(p.slug)}`} alt="" loading="lazy" style="display:block;width:100%;aspect-ratio:8/3;object-fit:cover;margin-bottom:8px" />
      <span style={`padding:0 24px;font-size:13px;font-weight:600;letter-spacing:.06em;text-transform:uppercase;color:${LINK}`}>{SERIES[p.series]}</span>
      <span style={`padding:0 24px;font-size:20px;line-height:1.3;font-weight:600;letter-spacing:-.01em;color:${INK}`}>{p.title}</span>
      <span style={`padding:0 24px;font-size:15.5px;line-height:1.55;color:${SOFT}`}>{p.lead}</span>
      <span style={`margin-top:auto;padding:0 24px;font-size:14px;color:${DIM}`}>
        {longDate(p.date)} · {p.minutes} min read
      </span>
    </a>
  );
}

export function BlogIndex({ posts, series }: { posts: Post[]; series?: Series }) {
  const shown = series ? posts.filter((p) => p.series === series) : posts;
  const chip = (href: string, label: string, on: boolean) => (
    <a href={href} style={`padding:8px 16px;border-radius:999px;font-size:15px;${on ? "background:#1E90FF;color:#FFFFFF" : `border:1px solid ${LINE};color:${SOFT}`}`}>
      {label}
    </a>
  );
  return (
    <SitePage title="Blog · Bike" description="A feature of Bike, the history of ERP, the stack behind Bike, and Bike set up for an industry: new posts every day.">
      <PageIntro eyebrow="Blog" title="Notes from building Bike">
        A feature of Bike, the history of ERP, the stack behind Bike, and Bike set up for an industry. New posts every day.
      </PageIntro>
      <section style="max-width:1160px;margin:0 auto;padding:48px 24px 96px">
        <nav aria-label="Series" style="display:flex;flex-wrap:wrap;gap:8px">
          {chip("/blog", "All", !series)}
          {(Object.keys(SERIES) as Series[]).map((s) => chip(`/blog?series=${s}`, SERIES[s], series === s))}
        </nav>
        <div style="margin-top:32px;display:grid;gap:20px;grid-template-columns:repeat(auto-fill,minmax(min(100%,340px),1fr))">
          {shown.map((p) => (
            <PostCard p={p} />
          ))}
        </div>
      </section>
      <StartFreeCta />
    </SitePage>
  );
}

// A post: the series and date, its title and lead, its banner, what's on the page, then the post with its figures
// numbered, more from the series and the trial.
export function BlogPost({ post, posts }: { post: Post; posts: Post[] }) {
  const more = posts.filter((p) => p !== post && p.series === post.series).slice(0, 3);
  const sections = post.parts.filter((b): b is Extract<Part, { kind: "h2" }> => b.kind === "h2").map((b) => b.text);
  let figure = 0;
  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "BlogPosting",
    headline: post.title,
    description: post.lead,
    datePublished: post.date,
    image: `https://bikeapp.si/site/${socialCard(post.slug)}`,
    url: `https://bikeapp.si/blog/${post.slug}`,
    author: { "@type": "Organization", name: "Bike", url: "https://bikeapp.si" },
    publisher: { "@type": "Organization", name: "Bike", logo: { "@type": "ImageObject", url: "https://bikeapp.si/apple-icon.png" } },
    timeRequired: `PT${post.minutes}M`,
  };
  return (
    <SitePage title={`${post.title} · Bike blog`} description={post.lead} card={{ image: socialCard(post.slug), alt: post.title, path: `/blog/${post.slug}`, published: post.date, jsonLd }}>
      <header style="max-width:860px;margin:0 auto;padding:120px 24px 32px">
        <p style={`margin:0;font-size:13.5px;font-weight:600;letter-spacing:.08em;text-transform:uppercase;color:${LINK}`}>
          <a href="/blog">Blog</a> · <a href={`/blog?series=${post.series}`}>{SERIES[post.series]}</a>
        </p>
        <h1 style={`margin:16px 0 0;font-size:clamp(32px,4.4vw,48px);line-height:1.12;font-weight:600;letter-spacing:-.03em;color:${INK}`}>{post.title}</h1>
        <p style={`margin:18px 0 0;font-size:19px;line-height:1.6;color:${SOFT}`}>{post.lead}</p>
        <p style={`margin:18px 0 0;font-size:15px;color:${DIM}`}>
          {longDate(post.date)} · {post.minutes} min read · By Bike
        </p>
      </header>
      <div style="max-width:1160px;margin:0 auto;padding:0 24px">
        <img src={`/site/${banner(post.slug)}`} alt="" style="display:block;width:100%;height:auto;border-radius:16px" />
      </div>
      <article style="max-width:760px;margin:0 auto;padding:40px 24px 64px">
        {sections.length > 2 ? (
          <nav aria-label="On this page" style={`margin:0 0 36px;padding:20px 24px;border:1px solid ${LINE};border-radius:14px`}>
            <p style={`margin:0 0 10px;font-size:13px;font-weight:600;letter-spacing:.08em;text-transform:uppercase;color:${DIM}`}>On this page</p>
            <ol style={`margin:0;padding:0;list-style:none;display:grid;gap:6px;font-size:15.5px;color:${SOFT}`}>
              {sections.map((t, i) => (
                <li>
                  <a href={`#${anchor(t)}`} style="display:flex;gap:12px">
                    <span class="mono" style={`color:${DIM}`}>{String(i + 1).padStart(2, "0")}</span>
                    {t}
                  </a>
                </li>
              ))}
            </ol>
          </nav>
        ) : null}
        <div class="prose" style={`font-size:17.5px;line-height:1.75;color:${SOFT}`}>
          {post.parts.map((b) => {
            if (b.kind === "h2") return <h2 id={anchor(b.text)} style="margin:44px 0 12px;scroll-margin-top:90px;font-size:26px;line-height:1.25;font-weight:600;letter-spacing:-.02em;color:#0F172B">{b.text}</h2>;
            if (b.kind !== "shot") return <DocBlock block={b} />;
            figure += 1;
            const drawn = b.src.startsWith("blog-");
            return (
              <figure style="margin:32px 0">
                {drawn ? (
                  <a href={`/site/${b.src}`} data-zoom aria-label={`${b.alt} (opens larger)`} style="display:block;cursor:zoom-in">
                    <img src={`/site/${b.src}`} alt={b.alt} loading="lazy" style="display:block;width:100%;height:auto;border-radius:14px" />
                  </a>
                ) : (
                  <Shot src={b.src} alt={b.alt} terminal={b.src.startsWith("cc-") ? true : undefined} address={b.src.startsWith("cc-") ? "claude — ~/fernwood-sales" : "fernwood.bikeapp.si"} />
                )}
                <figcaption style={`margin-top:10px;font-size:14.5px;line-height:1.5;color:${DIM}`}>
                  <b style={`font-weight:600;color:${SOFT}`}>Figure {figure}.</b> {b.alt}
                  {b.source || !drawn ? <span style="display:block;margin-top:2px;font-size:13px">{b.source ?? "Bike, on an invented sample company."}</span> : null}
                </figcaption>
              </figure>
            );
          })}
        </div>
      </article>
      {more.length ? (
        <section style="max-width:1160px;margin:0 auto;padding:0 24px 96px">
          <p style={`margin:0 0 20px;font-size:13.5px;font-weight:600;letter-spacing:.08em;text-transform:uppercase;color:${LINK}`}>More in {SERIES[post.series]}</p>
          <div style="display:grid;gap:20px;grid-template-columns:repeat(auto-fill,minmax(min(100%,340px),1fr))">
            {more.map((p) => (
              <PostCard p={p} />
            ))}
          </div>
        </section>
      ) : null}
      <StartFreeCta />
    </SitePage>
  );
}

export const blogRoutes: RouteDef[] = [
  {
    method: "get",
    path: "/blog",
    access: "root",
    handle: (c) => {
      const s = c.req.query("series");
      return c.html(<BlogIndex posts={publishedPosts()} {...(s && s in SERIES ? { series: s as Series } : {})} />);
    },
  },
  {
    method: "get",
    path: "/blog/:slug",
    access: "root",
    handle: (c) => {
      const posts = publishedPosts();
      const post = posts.find((p) => p.slug === c.req.param("slug"));
      return post ? c.html(<BlogPost post={post} posts={posts} />) : siteNotFound(c);
    },
  },
];
