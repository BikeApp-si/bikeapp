// What every page on bikeapp.si shares: the page around it with Geist, the header with the logo and the site's
// sections, the footer, and the parts inner pages are made of, in the look chosen on Dec 8 (the F home page,
// marketing/bike-home-g/index.html): a black fold with the logo's red-to-blue glows at the top of each page, white
// bands with dark text under it, Bike's blue, and a black horizon with the footer at the foot.
// Every page, the home page too, has the same header (the site's map as menus) and footer (every page by group).
import { raw } from "hono/html";
import type { Child } from "hono/jsx";
import { NAV } from "./nav.ts";
import { MEASURED } from "./measured.ts";
import { THEME_CSS } from "./theme-css.ts";
import { LOGO_PATH } from "./logo-path.ts";
import { GitHubBadge } from "./github-badge.tsx";

// The white bands' colours (the app's own tokens): text, a paragraph, small print, links, a card, a line.
export const INK = "#0F172B";
export const TEXT = INK;
export const SOFT = "#314158";
export const DIM = "#62748E";
export const LINK = "#1673D1";
export const PANEL = "#FFFFFF";
export const LINE = "#E3E6EA";
export const BLUE = "#1E90FF";
// The black parts: the fold, the horizon, the header and footer.
export const GROUND = "#05070D";
export const ON_DARK = "rgba(255,255,255,.7)";
export const SKY = "#8FD0FF";

// The closing line beside Start free, on every page: the sign-up page's own line.
export const START_LINE = "Set up in a few minutes. No credit card needed.";

// The site's rules the inline styles can't carry: the fonts, links, the mono face, the header's menus, and the F
// page's own classes (theme-css.ts).
const CSS = `@font-face{font-family:Geist;src:url(/site/Geist-Variable.woff2) format("woff2");font-weight:100 900;font-display:swap}
@font-face{font-family:'Geist Mono';src:url(/site/GeistMono-Variable.woff2) format("woff2");font-weight:100 900;font-display:swap}
html{scroll-padding-top:80px;overflow-x:clip}body{margin:0;background:${GROUND};overflow-x:clip}
a{color:${LINK};text-decoration:none}a:hover{color:#0F5CA8}
.fold a:hover,.horizon a:hover,.site-head a:hover,.site-foot a:hover,.agents a:hover{color:#FFFFFF}
.card:hover{border-color:#BBDDFF}
.prose ul{list-style:disc}.prose ol{list-style:decimal}
input::placeholder{color:${DIM}}
.fold,.horizon,.agents{color:#FFFFFF}
.site-head{position:fixed;left:0;right:0;top:0;z-index:30;border-bottom:1px solid rgba(255,255,255,.1);background:rgba(5,7,13,.92);-webkit-backdrop-filter:saturate(160%) blur(14px);backdrop-filter:saturate(160%) blur(14px)}
.site-head a{color:rgba(255,255,255,.9)}
.nav-group{position:relative}
.nav-menu{display:none;position:absolute;left:-16px;top:100%;z-index:20;padding-top:12px}
.nav-group:hover .nav-menu,.nav-group:focus-within .nav-menu{display:block}
.nav-menu-in{min-width:300px;padding:10px;border:1px solid rgba(255,255,255,.12);border-radius:12px;background:#0B1020;box-shadow:0 24px 60px rgba(0,0,0,.5)}
.nav-menu a{display:block;padding:8px 10px;border-radius:8px}.nav-menu a:hover{background:rgba(255,255,255,.06)}
.nav-phone{display:none}
.nav-phone summary{list-style:none;cursor:pointer}.nav-phone summary::-webkit-details-marker{display:none}
@media (max-width:1020px){.nav-wide{display:none!important}.nav-phone{display:block}}
${THEME_CSS}`;

// The whole page: head, header, the page's own parts, footer. home: the home page.
// A page's own preview card and its article facts (a blog post); other pages use the site's card.
export type PageCard = { image: string; alt: string; path: string; published?: string; jsonLd?: object };
export function SitePage({ title, description, home = false, card, children }: { title: string; description?: string; home?: boolean; card?: PageCard; children?: Child }) {
  const image = card ? `https://bikeapp.si/site/${card.image}` : "https://bikeapp.si/og.png";
  // Standards mode, so the page lays out as designed.
  return (
    <>
    {raw("<!DOCTYPE html>")}
    <html lang="en">
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <title>{title}</title>
        {description ? <meta name="description" content={description} /> : null}
        {/* The preview image a link shows in LinkedIn, WhatsApp or Slack. */}
        <meta property="og:site_name" content="Bike" />
        <meta property="og:type" content={card?.published ? "article" : "website"} />
        {card ? <link rel="canonical" href={`https://bikeapp.si${card.path}`} /> : null}
        {card ? <meta property="og:url" content={`https://bikeapp.si${card.path}`} /> : null}
        {description ? <meta property="og:description" content={description} /> : null}
        {card?.published ? <meta property="article:published_time" content={card.published} /> : null}
        <meta property="og:title" content={title} />
        <meta property="og:image" content={image} />
        <meta property="og:image:width" content="1200" />
        <meta property="og:image:height" content="630" />
        <meta property="og:image:alt" content={card?.alt ?? "Bike: the apps your company runs on, built from how you work"} />
        <meta name="twitter:card" content="summary_large_image" />
        <meta name="twitter:image" content={image} />
        {card?.jsonLd ? <script type="application/ld+json">{raw(JSON.stringify(card.jsonLd).replace(/</g, "\\u003c"))}</script> : null}
        <link rel="icon" href="/favicon.ico" sizes="any" />
        <link rel="icon" href="/icon.svg" type="image/svg+xml" />
        <link rel="apple-touch-icon" href="/apple-icon.png" />
        <link rel="preload" href="/site/Geist-Variable.woff2" as="font" type="font/woff2" crossorigin="anonymous" />
        <link rel="stylesheet" href="/assets/app.css" />
        <style dangerouslySetInnerHTML={{ __html: CSS }} />
        <script src="/assets/alpine.min.js" defer></script>
      </head>
      <body>
        <div style={`position:relative;background:#FFFFFF;color:${INK};font-family:Geist,system-ui,sans-serif;overflow-x:clip`}>
          <SiteHeader home={home} />
          {children}
          <SiteFooter home={home} />
          <ZoomDialog />
        </div>
      </body>
    </html>
    </>
  );
}

// Bike's mark: the white b on Bike's blue square.
export function Logo({ size }: { size: number; defs?: boolean }) {
  return (
    <svg width={size} height={size} viewBox="-28 -28 216 216" role="img" aria-label="Bike">
      <rect x="-28" y="-28" width="216" height="216" rx="54" fill="#1E90FF"></rect>
      <path fill="#FFFFFF" fill-rule="evenodd" d={LOGO_PATH}></path>
    </svg>
  );
}

// The header, over the top of the page's black fold: the logo, the site's map as menus (nav.ts) that open on hover
// or focus, Videos, Open source, Pricing and Contact as plain links (Contact last), Log in and Start free; on a phone
// one Menu that opens to every page.
export function SiteHeader(_: { home: boolean }) {
  const plain: [string, string][] = [
    ["Videos", "/videos"],
    ["Open source", "/open-source"],
    ["Pricing", "/pricing"],
    ["Contact", "/contact"],
  ];
  const menus = NAV.filter((g) => g.label !== "Company");
  return (
    <header class="site-head">
      <div style="max-width:1200px;margin:0 auto;padding:16px 24px;display:flex;align-items:center;gap:28px">
        <a href="/" style="display:flex;align-items:center;gap:10px;color:#FFFFFF;font-weight:600;font-size:20px">
          <Logo size={32} />
          Bike
        </a>
        <nav aria-label="Main" class="nav-wide" style="display:flex;gap:24px;align-items:center;font-size:15px;font-weight:450;flex:1;justify-content:center">
          {menus.map((g) => (
            <div class="nav-group">
              <a href={g.href} style="display:inline-flex;align-items:center;gap:4px">
                {g.label}
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
                  <path d="m6 9 6 6 6-6"></path>
                </svg>
              </a>
              <div class="nav-menu">
                <div class="nav-menu-in" style={g.links.length > 7 ? "display:grid;grid-template-columns:repeat(2,minmax(0,1fr));min-width:640px" : ""}>
                  {g.links.map((l) => (
                    <a href={l.href}>
                      <span style="display:block;color:#FFFFFF;font-size:15px">{l.label}</span>
                      {l.text ? <span style="display:block;margin-top:2px;color:#8A94A6;font-size:13.5px">{l.text}</span> : null}
                    </a>
                  ))}
                </div>
              </div>
            </div>
          ))}
          {plain.map(([label, href]) => (
            <a href={href}>{label}</a>
          ))}
        </nav>
        <div class="nav-wide" style="display:flex;gap:12px;align-items:center">
          <GitHubBadge />
          <a href="/login" style="color:#FFFFFF;font-size:15px;padding:10px 14px">
            Log in
          </a>
          <a href="/signup" style={`background:${BLUE};color:#FFFFFF;font-size:15px;font-weight:500;padding:10px 18px;border-radius:8px`}>
            Start free
          </a>
        </div>
        <details class="nav-phone" style="margin-left:auto">
          <summary style="padding:8px 14px;border:1px solid rgba(255,255,255,.25);border-radius:8px;color:#FFFFFF;font-size:15px;font-weight:500">Menu</summary>
          <nav aria-label="Menu" style={`position:absolute;left:0;right:0;top:100%;z-index:20;max-height:80vh;overflow-y:auto;padding:16px 24px 24px;border-bottom:1px solid rgba(255,255,255,.12);background:${GROUND}`}>
            {NAV.map((g) => (
              <div style="margin-bottom:18px">
                <div style="font-size:14px;font-weight:600;color:#FFFFFF">{g.label}</div>
                <div style="margin-top:6px;display:flex;flex-wrap:wrap;gap:6px 18px;font-size:15px">
                  {g.links.map((l) => (
                    <a href={l.href}>{l.label}</a>
                  ))}
                </div>
              </div>
            ))}
            <div style="display:flex;gap:16px;align-items:center;font-size:15px">
              <GitHubBadge />
              <a href="/videos">Videos</a>
              <a href="/login" style="color:#FFFFFF">
                Log in
              </a>
              <a href="/signup" style={`color:${SKY}`}>
                Start free
              </a>
            </div>
          </nav>
        </details>
      </div>
    </header>
  );
}

const footerColumn = (title: string, links: [string, string][]) => (
  <div style="display:flex;flex-direction:column;gap:10px">
    <div style="color:#FFFFFF;font-weight:600">{title}</div>
    {links.map(([label, href]) => (
      <a href={href} style="color:#7C8AA5">
        {label}
      </a>
    ))}
  </div>
);

// The footer, on black: every page of the site's map by group, then the small line.
export function SiteFooter(_: { home: boolean }) {
  return (
    <footer class="site-foot" style={`background:${GROUND};color:#7C8AA5`}>
      <div style="max-width:1200px;margin:0 auto;padding:56px 24px 0;display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:32px;font-size:14px">
        <div>
          <div style="display:flex;align-items:center;gap:10px;color:#FFFFFF;font-weight:600;font-size:18px">
            <Logo size={26} />
            Bike
          </div>
          <p style="margin:12px 0 0;line-height:1.6">The ERP built for AI to run, and for you to control.</p>
        </div>
        {NAV.map((g) => footerColumn(g.label, g.links.map((l): [string, string] => [l.label === "Overview" ? `${g.label} overview` : l.label, l.href])))}
        {footerColumn("Build with", [
          ["Bike on GitHub", "https://github.com/BikeApp-si/bikeapp"],
          ["llms.txt", "/llms.txt"],
          ["Log in", "/login"],
          ["Start free", "/signup"],
        ])}
      </div>
      <div style="max-width:1200px;margin:48px auto 0;padding:24px;border-top:1px solid rgba(255,255,255,.1);font-size:14px">© 2026 Bike · bikeapp.si</div>
    </footer>
  );
}

// --- the parts inner pages are made of ---------------------------------------------------------------------------

// The logo's colours as light, for a dark part of a page that isn't a fold.
export function Glow({ style = "" }: { style?: string }) {
  return (
    <div
      aria-hidden="true"
      style={`position:absolute;left:50%;top:-200px;width:1100px;height:700px;transform:translateX(-50%);pointer-events:none;background:radial-gradient(40% 45% at 30% 50%,rgba(255,30,70,.22),transparent 70%),radial-gradient(40% 45% at 70% 45%,rgba(30,144,255,.28),transparent 70%),radial-gradient(35% 40% at 50% 60%,rgba(124,92,255,.3),transparent 70%);${style}`}
    ></div>
  );
}

// The small top line of a fold, in the logo's gradient ring, as the home page's "A new species of ERP software".
export function Eyebrow({ children }: { children?: Child }) {
  return (
    <p style="margin:0;display:inline-block;padding:1px;border-radius:999px;background:linear-gradient(90deg,#FF1E46 0%,#C23BD4 35%,#7C5CFF 60%,#1E90FF 85%,#8FD0FF 100%)">
      <span style="display:inline-flex;align-items:center;border-radius:999px;padding:4px 14px;background:linear-gradient(90deg,rgba(255,30,70,0.22),rgba(124,92,255,0.18) 55%,rgba(30,144,255,0.22)),#0B0D16">
        <span style="font-size:14px;font-weight:500;color:#FFFFFF">{children}</span>
      </span>
    </p>
  );
}

// A heading's second phrase: on a fold in the logo's red-to-blue, on white in Bike's blue.
export const SECOND = "background:linear-gradient(90deg,#8FD0FF 0%,#1E90FF 60%,#4F7CFF 100%);-webkit-background-clip:text;background-clip:text;color:transparent";

// The opening of an inner page: the black fold under the header, with a small line, the heading and a paragraph,
// centred (left: Security, Privacy, Terms).
export function PageIntro({ eyebrow, title, left, children }: { eyebrow?: string; title: Child; left?: boolean; children?: Child }) {
  return (
    <section class="fold" style={`position:relative;padding:160px 24px 96px;text-align:${left ? "left" : "center"};color:#FFFFFF`}>
      <div style={`position:relative;max-width:${left ? "880px" : "960px"};margin:0 auto`}>
        {eyebrow ? <Eyebrow>{eyebrow}</Eyebrow> : null}
        <h1 style="margin:24px 0 0;font-size:clamp(40px,6vw,68px);line-height:1.02;font-weight:600;letter-spacing:-.04em;color:#FFFFFF;text-wrap:balance">{title}</h1>
        {children ? <p style={`margin:24px ${left ? "0" : "auto"} 0;max-width:720px;font-size:19px;line-height:1.6;color:${ON_DARK}`}>{children}</p> : null}
      </div>
    </section>
  );
}

// The black strip under the header, for a page that opens without a fold (the docs).
export const HeaderStrip = () => <div class="fold" aria-hidden="true" style="height:69px"></div>;

// A band of an inner page, on white, at the site's width.
export function Band({ id, width = 1160, children, style = "" }: { id?: string; width?: number; children?: Child; style?: string }) {
  return (
    <section id={id} style={`position:relative;max-width:${width}px;margin:0 auto;padding:64px 24px;${style}`}>
      {children}
    </section>
  );
}

// A band's small label and heading, as the home page's white bands: the label in capitals, the second phrase greyed.
export function Heading({ label, title, second, color = LINK }: { label?: string; title: Child; second?: Child; color?: string }) {
  return (
    <>
      {label ? <p style={`margin:0;font-size:13.5px;font-weight:600;letter-spacing:.08em;text-transform:uppercase;color:${color}`}>{label}</p> : null}
      <h2 style={`margin:14px 0 0;max-width:860px;font-size:clamp(28px,3.6vw,36px);line-height:1.15;font-weight:600;letter-spacing:-.025em;color:${INK}`}>
        {title}
        {second ? (
          <>
            {" "}
            <span style={`color:${DIM}`}>{second}</span>
          </>
        ) : null}
      </h2>
    </>
  );
}

// A paragraph on white.
export function Para({ children, style = "" }: { children?: Child; style?: string }) {
  return <p style={`margin:16px 0 0;max-width:760px;font-size:17px;line-height:1.6;color:${SOFT};${style}`}>{children}</p>;
}

// A card, as the home page's: white, one light line.
export function Card({ children, style = "" }: { children?: Child; style?: string }) {
  return (
    <div class="card" style={`padding:24px;border:1px solid ${LINE};border-radius:14px;background:${PANEL};${style}`}>
      {children}
    </div>
  );
}

// The site's two buttons: Bike's blue, and outlined (dark: on a black part of the page).
export function Button({ href, children, outline, dark, style = "" }: { href: string; children?: Child; outline?: boolean; dark?: boolean; style?: string }) {
  const look = outline ? `border:1px solid ${dark ? "rgba(255,255,255,.2)" : LINE};color:${dark ? "#FFFFFF" : INK}` : `background:${BLUE};color:#FFFFFF`;
  return (
    <a href={href} style={`display:inline-flex;align-items:center;gap:8px;padding:12px 22px;border-radius:8px;font-size:16px;font-weight:500;${look};${style}`}>
      {children}
    </a>
  );
}

// Every "Start free" goes straight to sign-up.
export const StartFree = ({ style }: { style?: string }) => (
  <Button href="/signup" {...(style ? { style } : {})}>
    Start free
  </Button>
);

// "See every feature →": a section's link to the page that says more.
export function MoreLink({ href, children }: { href: string; children?: Child }) {
  return (
    <a href={href} class="more" style="display:inline-flex;margin-top:20px">
      {children} →
    </a>
  );
}

// The invitation that closes a page: the black horizon with Bike's blue rising from the foot, as the home page's.
export function StartFreeCta() {
  return (
    <section class="horizon" style="color:#FFFFFF">
      <div style="max-width:1200px;margin:0 auto;padding:130px 24px 120px">
        <h2 class="final">
          Start <span class="grad">free</span>
        </h2>
        <p style={`margin:20px 0 0;font-size:19px;line-height:1.55;color:${ON_DARK}`}>{START_LINE}</p>
        <div style="display:flex;gap:12px;flex-wrap:wrap;margin-top:40px">
          <a href="/signup" style={`background:${BLUE};color:#FFFFFF;font-size:17px;font-weight:500;padding:15px 26px;border-radius:8px`}>
            Start free
          </a>
          <a href="/videos" style="border:1px solid rgba(255,255,255,0.2);color:#FFFFFF;font-size:17px;font-weight:500;padding:14px 26px;border-radius:8px">
            <span aria-hidden="true">▶</span> Watch videos
          </a>
        </div>
      </div>
    </section>
  );
}

// A product screenshot in a window, as the home page's: Bike in a white window (grey dots, the address centred, a
// light glass over it), Claude Code (terminal) in a black one with its coloured dots. A click opens it large (the
// page's zoom dialog); without scripts the link opens the picture itself.
export function Shot({ src, alt, address = "fernwood.bikeapp.si", terminal }: { src: string; alt: string; address?: string; terminal?: boolean }) {
  const img = (
    <a href={`/site/${src}`} data-zoom aria-label={`${alt} (opens larger)`} style="display:block;cursor:zoom-in;position:relative">
      <img src={`/site/${src}`} alt={alt} loading="lazy" style="display:block;width:100%;height:auto" />
      {terminal ? null : <span class="glass"></span>}
    </a>
  );
  if (terminal)
    return (
      <figure class="cwin" style="margin:0">
        <div class="cbar" aria-hidden="true">
          <i style="background:#FF5F57"></i>
          <i style="background:#FEBC2E"></i>
          <i style="background:#28C840"></i>
          <span class="curl mono">{address}</span>
        </div>
        {img}
      </figure>
    );
  return (
    <figure class="win" style="margin:0;box-shadow:0 24px 60px rgba(15,23,43,.08)">
      <div class="winbar" aria-hidden="true">
        <i></i>
        <i></i>
        <i></i>
        <span>{address}</span>
      </div>
      {img}
    </figure>
  );
}

// Screenshots side by side, each with its caption under it.
export function ShotGrid({ items, columns = 2 }: { items: { src: string; alt: string; address?: string; terminal?: boolean }[]; columns?: number }) {
  return (
    <div style={`display:grid;gap:28px;grid-template-columns:repeat(auto-fit,minmax(min(100%,${columns > 2 ? 340 : 440}px),1fr))`}>
      {items.map((s) => (
        <div>
          <Shot src={s.src} alt={s.alt} {...(s.address ? { address: s.address } : {})} {...(s.terminal ? { terminal: true } : {})} />
          <p style={`margin:12px 4px 0;font-size:14.5px;line-height:1.5;color:${DIM}`}>{s.alt}</p>
        </div>
      ))}
    </div>
  );
}

// The zoom dialog every page carries: a screenshot's link opens its picture large over the page, closed by a click,
// the close button or Escape.
export function ZoomDialog() {
  return (
    <>
      <dialog id="zoom" aria-label="Screenshot" style="margin:auto;max-width:96vw;max-height:94vh;padding:0;border:1px solid rgba(255,255,255,.15);border-radius:12px;background:#0B1020;overflow:auto">
        <button type="button" data-zoom-close aria-label="Close" style="position:sticky;top:10px;float:right;margin:10px 10px -46px 0;width:44px;height:44px;border:0;border-radius:50%;background:rgba(5,7,13,.8);color:#FFFFFF;font-size:22px;cursor:pointer;z-index:1">
          ×
        </button>
        <img alt="" style="display:block;max-width:94vw;max-height:92vh;width:auto;height:auto" />
      </dialog>
      {raw(`<style>#zoom::backdrop{background:rgba(3,5,10,.85)}</style><script>
document.addEventListener("click",function(e){var a=e.target.closest&&e.target.closest("a[data-zoom]");var d=document.getElementById("zoom");if(!d)return;
if(a){e.preventDefault();var i=d.querySelector("img");i.src=a.getAttribute("href");i.alt=a.querySelector("img").alt;d.showModal();return}
if(d.open&&(e.target===d||e.target.closest("[data-zoom-close]")||e.target.tagName==="IMG"))d.close()});
</script>`)}
    </>
  );
}

// The AI cost of building an app, as measured (measured.ts): How it works and Why Bike show it, as the home page's
// cost card.
export function BuildCost() {
  const rows: [string, string][] = [
    ["Apps built", MEASURED.build.apps],
    ["Rows imported", MEASURED.build.rows],
    ["AI calls", MEASURED.build.calls],
    ["AI in everyday work", "Almost none"],
  ];
  return (
    <div class="costcard" style="margin:0 auto;width:100%;max-width:460px;box-sizing:border-box">
      <div style={`font-size:14px;color:${DIM}`}>AI cost of building an app from its documents</div>
      <div style={`margin:4px 0 12px;font-size:17px;font-weight:600;color:${INK}`}>A sales CRM, from a write-up and an old CRM’s exports</div>
      {rows.map(([k, v]) => (
        <div class="frow">
          <span>{k}</span>
          <b>{v}</b>
        </div>
      ))}
      <div class="frow">
        <span>What the AI cost us</span>
        <b class="big">{MEASURED.build.cost}</b>
      </div>
    </div>
  );
}
