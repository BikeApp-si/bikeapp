// The first fold's videos (Dec 31): two rows of two, each the same work two ways. On the left always Bike, on the right
// always any AI agent, with what the person does under each. "Build in an afternoon": an app built from documents in
// Bike, and in claude.ai connected to Bike. "Operate with or without AI": a change by point and click in Bike, and one
// asked in claude.ai. Bike's are recorded from Bike (e2e/hero-video.spec.ts); claude.ai's are made from real claude.ai
// captures. They play muted on a loop, as MP4 (H.264), which every browser plays, even where the visitor asks for less
// motion (they are calm screen recordings, Dec 9); each has its Pause button, and a click opens it large in a popup.
import { raw } from "hono/html";

type Side = { video: string; poster: string; title: string };
export const HERO_SETS: { heading: string; bike: Side; claude: Side }[] = [
  {
    heading: "Build in an afternoon.",
    bike: { video: "hero-build-bike.mp4", poster: "hero-build-bike.jpg", title: "Bike · Chats" },
    claude: { video: "hero-build-claude-ai.mp4", poster: "hero-build-claude-ai.jpg", title: "claude.ai · connected to Bike" },
  },
  {
    heading: "Operate with or without AI.",
    bike: { video: "hero-point-and-click.mp4", poster: "hero-point-and-click.jpg", title: "Bike · Customer contracts" },
    claude: { video: "hero-claude-ai.mp4", poster: "hero-claude-ai.jpg", title: "claude.ai · connected to Bike" },
  },
];

// What the person does, under each video.
type Words = { does: string; more: string };
const WORDS: { bike: Words; ai: Words }[] = [
  {
    bike: { does: "Describe it, then click Create.", more: "Write how you work and attach your files. Bike plans the app; you read it first." },
    ai: { does: "Ask in chat.", more: "Give your AI your files. It plans the app in Bike; you read it and click Create." },
  },
  {
    bike: { does: "Point and click.", more: "Edit a cell, move a step, approve. No AI needed." },
    ai: { does: "Just ask.", more: "“Move that deal to Won and log the call.” Bike checks every change and records it." },
  },
];

const Col = ({ v, w, ai }: { v: Side; w: Words; ai?: boolean }) => (
  <figure class="hcol">
    <p class={`hwho ${ai ? "ai" : ""}`}>{ai ? <>Any AI agent <small>Claude, ChatGPT, Cursor and more</small></> : "In Bike"}</p>
    <div class="heroshot-win" data-one>
      <div>
        <div class="macbar"><i></i><i></i><i></i><span>{v.title}</span></div>
        <video src={`/site/${v.video}`} poster={`/site/${v.poster}`} autoplay muted loop playsinline preload="auto" aria-hidden="true"></video>
      </div>
      <button type="button" class="hopen" aria-haspopup="dialog" aria-label={`Open the video larger: ${v.title}`}></button>
      <button type="button" class="hs-pause" aria-label="Pause the video" aria-pressed="false">
        <svg class="i-pause" viewBox="0 0 24 24" width="14" height="14" fill="currentColor"><rect x="6" y="5" width="4" height="14" rx="1" /><rect x="14" y="5" width="4" height="14" rx="1" /></svg>
        <svg class="i-play" viewBox="0 0 24 24" width="14" height="14" fill="currentColor"><path d="M7 5v14l12-7z" /></svg>
      </button>
    </div>
    <figcaption class="hcap"><b>{w.does}</b>{w.more}</figcaption>
  </figure>
);

export function HeroShot() {
  return (
    <div class="hgrid">
      {HERO_SETS.map((s, i) => (
        <section>
          <h2 class="setline">{s.heading}</h2>
          <div class="hpair"><Col v={s.bike} w={WORDS[i]!.bike} /><Col v={s.claude} w={WORDS[i]!.ai} ai /></div>
        </section>
      ))}
      <dialog class="hpop" aria-label="Video">
        <div class="macbar"><i></i><i></i><i></i><span></span></div>
        <button type="button" class="hclose" aria-label="Close"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg></button>
        <video muted loop playsinline controls></video>
      </dialog>
      {raw(`<script>
// The popup starts its video from the beginning; the ones on the page wait while it is open, then go on (not one a
// visitor had paused). It closes on X, Esc, or a click outside.
(() => {
  const pop = document.querySelector(".hpop"), big = pop.querySelector("video");
  const wins = [...document.querySelectorAll("[data-one]")].map((w) => ({ v: w.querySelector("video"), pause: w.querySelector(".hs-pause"), open: w.querySelector(".hopen"), title: w.querySelector(".macbar span").textContent }));
  const paused = (w) => w.pause.getAttribute("aria-pressed") === "true";
  wins.forEach((w) => {
    w.v.muted = true; w.v.play().catch(() => {});
    w.pause.addEventListener("click", () => {
      const stop = !paused(w);
      w.pause.setAttribute("aria-pressed", String(stop));
      w.pause.setAttribute("aria-label", stop ? "Play the video" : "Pause the video");
      stop ? w.v.pause() : w.v.play().catch(() => {});
    });
    w.open.addEventListener("click", () => {
      wins.forEach((o) => o.v.pause());
      pop.setAttribute("aria-label", w.title);
      pop.querySelector(".macbar span").textContent = w.title;
      big.poster = w.v.poster; big.src = w.v.src; big.muted = true;
      pop.showModal();
      big.play().catch(() => {});
    });
  });
  pop.querySelector(".hclose").addEventListener("click", () => pop.close());
  pop.addEventListener("click", (e) => { if (e.target === pop) pop.close(); });
  pop.addEventListener("close", () => { big.pause(); big.removeAttribute("src"); big.load(); wins.forEach((w) => { if (!paused(w)) w.v.play().catch(() => {}); }); });
})()
</script>`)}
    </div>
  );
}
