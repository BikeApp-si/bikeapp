// The videos page (/videos): the demo player, in the site's look: the list at the left, the chosen video at
// the right with what it shows, one screen high on a black page with the fold's glows. A video not yet recorded shows
// a card that says so. The list's links are #hashes; a small script shows the chosen one and pauses the others, and
// without scripts the first shows.
import { raw } from "hono/html";
import type { RouteDef } from "../../web/routes.ts";
import { SitePage } from "./chrome.tsx";
import { VIDEOS, type Video } from "./content/videos.ts";

const CSS = `.vids *{box-sizing:border-box;min-width:0}
.vids{display:flex;flex-direction:column;min-height:100vh;padding-top:69px;color:#FFFFFF;background-color:#05070D;background-image:radial-gradient(60% 420px at 20% 0%,rgba(255,30,70,0.30),transparent 75%),radial-gradient(50% 60% at 100% 100%,rgba(0,178,255,0.30),transparent 78%),radial-gradient(40% 300px at 60% 0%,rgba(30,144,255,0.22),transparent 75%)}
.vids a{color:#8FD0FF}.vids a:hover{color:#FFFFFF}
.v-app{flex:1;display:grid;grid-template-columns:320px minmax(0,1fr);max-width:1440px;width:100%;margin:0 auto}
.v-side{border-right:1px solid rgba(255,255,255,0.1);padding:32px 16px 32px 24px}
.v-side h1{margin:0 0 4px;font-size:28px;line-height:1.1;letter-spacing:-0.02em;font-weight:600}
.v-side p{margin:0 0 22px;color:rgba(255,255,255,0.6);font-size:15px}
.v-side ol{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:4px}
.v-side a{display:flex;gap:12px;align-items:flex-start;padding:10px 12px;border-radius:10px;color:#FFFFFF;min-height:44px}
.v-side a:hover{background:rgba(255,255,255,0.05)}
.v-side a[aria-current]{background:rgba(30,144,255,0.16);box-shadow:inset 0 0 0 1px rgba(143,208,255,0.35)}
.v-ico{flex:none;width:28px;height:28px;border-radius:8px;display:grid;place-items:center;background:rgba(255,255,255,0.08);color:#8FD0FF;font-size:12px}
.v-side .v-t{display:flex;flex-direction:column}.v-side .v-t b{font-weight:500;font-size:15.5px}.v-side .v-t span{font-size:13px;color:rgba(255,255,255,0.55)}
.v-main{padding:32px 32px 40px}
.v-panel{display:grid;grid-template-columns:minmax(0,1fr) 320px;gap:32px}
.v-panel[hidden]{display:none}
.v-player{border:1px solid rgba(255,255,255,0.14);border-radius:14px;overflow:hidden;background:#0B1020;aspect-ratio:16/9;box-shadow:0 24px 60px rgba(0,0,0,0.45)}
.v-player video{display:block;width:100%;height:100%;background:#000}
.v-card{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:8px;background:radial-gradient(70% 70% at 50% 40%,rgba(30,144,255,0.25),transparent 70%),#0B1020}
.v-card .v-ct{font-size:28px;font-weight:600;letter-spacing:-0.02em;text-align:center;padding:0 16px}.v-card .v-cm{font-size:13px;letter-spacing:0.04em;color:#8FD0FF}
.v-step{display:flex;justify-content:space-between;gap:16px;margin-top:16px}
.v-step a{display:flex;flex-direction:column;padding:10px 14px;border:1px solid rgba(255,255,255,0.12);border-radius:10px;color:#FFFFFF;max-width:48%}
.v-step a span{font-size:13px;color:rgba(255,255,255,0.55)}.v-step .v-next{text-align:right;margin-left:auto}
.v-info{display:flex;flex-direction:column;justify-content:space-between;gap:28px}
.v-info h2{margin:0;font-size:28px;line-height:1.15;letter-spacing:-0.02em;font-weight:600}
.v-line{margin:10px 0 0;color:rgba(255,255,255,0.75);font-size:16.5px;line-height:1.55}
.v-lbl{margin:24px 0 8px;font-size:13.5px;color:#8FD0FF}
.v-info ul{margin:0;padding-left:18px;color:rgba(255,255,255,0.8);display:flex;flex-direction:column;gap:6px;line-height:1.55}
.v-end{border:1px solid rgba(255,255,255,0.12);border-radius:14px;padding:18px;background:rgba(11,16,32,0.7)}
.v-end p{margin:0;display:flex;flex-direction:column;gap:4px}.v-end span{color:rgba(255,255,255,0.65);font-size:15px}
.v-btns{display:flex;gap:10px;margin-top:14px;flex-wrap:wrap}
.vids .v-b1,.vids .v-b2{display:inline-flex;align-items:center;height:44px;padding:0 18px;border-radius:8px;font-weight:500;color:#FFFFFF}
.v-b1{background:linear-gradient(90deg,#FF1E46 0%,#7C5CFF 50%,#1E90FF 100%)}.v-b2{border:1px solid rgba(255,255,255,0.2)}
@media(max-width:1200px){.v-panel{grid-template-columns:minmax(0,1fr)}}
@media(max-width:900px){.v-app{grid-template-columns:minmax(0,1fr)}.v-side{border-right:0;border-bottom:1px solid rgba(255,255,255,0.1)}.v-main{padding:24px 16px}}`;

const SCRIPT = `<script>{const panels=[...document.querySelectorAll(".v-panel")],picks=[...document.querySelectorAll("[data-pick]")];
function show(id){if(!panels.some(p=>p.id===id))id=panels[0].id;
panels.forEach(p=>{const on=p.id===id;p.hidden=!on;if(!on)p.querySelectorAll("video").forEach(v=>v.pause())});
picks.forEach(a=>a.dataset.pick===id?a.setAttribute("aria-current","true"):a.removeAttribute("aria-current"))}
addEventListener("hashchange",()=>show(location.hash.slice(1)));show(location.hash.slice(1));}</script>`;

function Panel({ v, i }: { v: Video; i: number }) {
  const prev = VIDEOS[i - 1];
  const next = VIDEOS[i + 1];
  return (
    <section class="v-panel" id={v.id} aria-labelledby={`${v.id}-h`} hidden={i > 0}>
      <div>
        {v.file ? (
          <div class="v-player">
            <video controls preload="none" playsinline poster={`/site/${v.file.poster}`}>
              <source src={`/site/${v.file.src}`} type="video/mp4" />
              <track kind="captions" src={`/site/${v.file.vtt}`} srclang="en" label="English" />
            </video>
          </div>
        ) : (
          <div class="v-player v-card" role="img" aria-label={`${v.title}, coming soon`}>
            <span class="v-ct">{v.title}</span>
            <span class="v-cm">Coming soon</span>
          </div>
        )}
        <nav class="v-step" aria-label="More videos">
          {prev ? (
            <a href={`#${prev.id}`}>
              <span>← Previous</span>
              <b>{prev.title}</b>
            </a>
          ) : (
            <span></span>
          )}
          {next ? (
            <a class="v-next" href={`#${next.id}`}>
              <span>Next →</span>
              <b>{next.title}</b>
            </a>
          ) : null}
        </nav>
      </div>
      <div class="v-info">
        <div>
          <h2 id={`${v.id}-h`}>{v.title}</h2>
          <p class="v-line">{v.line}</p>
          <p class="v-lbl">In this video</p>
          <ul>
            {v.see.map((s) => (
              <li>{s}</li>
            ))}
          </ul>
        </div>
        <div class="v-end">
          <p>
            <b>Want this for your company?</b>
            <span>Start free, or run the open-source Bike on your own server.</span>
          </p>
          <div class="v-btns">
            <a class="v-b1" href="/signup">
              Start free
            </a>
            <a class="v-b2" href="/open-source">
              Open source
            </a>
          </div>
        </div>
      </div>
    </section>
  );
}

export function VideosPage() {
  return (
    <SitePage title="Videos · Bike" description="Short videos of Bike at work, recorded on a test company with sample data.">
      <style dangerouslySetInnerHTML={{ __html: CSS }} />
      <div class="vids">
        <main class="v-app" id="main">
          <aside class="v-side" aria-label="Videos">
            <h1>See Bike at work</h1>
            <p>Short tours, recorded on a test company with sample data.</p>
            <ol>
              {VIDEOS.map((v, i) => (
                <li>
                  <a href={`#${v.id}`} data-pick={v.id} aria-current={i === 0 ? "true" : undefined}>
                    <span class="v-ico">{v.file ? "▶" : "•"}</span>
                    <span class="v-t">
                      <b>{v.title}</b>
                      <span>{v.file ? v.file.mins : "Coming soon"}</span>
                    </span>
                  </a>
                </li>
              ))}
            </ol>
          </aside>
          <div class="v-main">
            {VIDEOS.map((v, i) => (
              <Panel v={v} i={i} />
            ))}
          </div>
        </main>
      </div>
      {raw(SCRIPT)}
    </SitePage>
  );
}

export const videosRoutes: RouteDef[] = [{ method: "get", path: "/videos", access: "root", handle: (c) => c.html(<VideosPage />) }];
