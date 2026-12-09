// The first fold's videos (Dec 9): two sets, each the same work two ways, one video over the other, split by a handle
// that drags either way. "Build in an afternoon": an app built from documents in Bike, and in claude.ai connected to
// Bike. "Operate with or without AI": a change by point and click in Bike, and one asked in claude.ai. Bike's are
// recorded from Bike (e2e/hero-video.spec.ts); claude.ai's are made from real claude.ai captures. They play muted on
// a loop, as MP4 (H.264), which every browser plays, even where the visitor asks for less motion (they are calm
// screen recordings, Dec 9); each set's Pause button stops both of its videos.
import { raw } from "hono/html";

type Side = { video: string; poster: string; title: string; tag: string };
export const HERO_SETS: { heading: string; label: string; bike: Side; claude: Side }[] = [
  {
    heading: "Build in an afternoon.",
    label: "An app built from documents two ways: in Bike, and by asking in claude.ai connected to Bike",
    bike: { video: "hero-build-bike.mp4", poster: "hero-build-bike.jpg", title: "Bike · Chats", tag: "In Bike" },
    claude: { video: "hero-build-claude-ai.mp4", poster: "hero-build-claude-ai.jpg", title: "claude.ai · connected to Bike", tag: "In claude.ai" },
  },
  {
    heading: "Operate with or without AI.",
    label: "The same everyday work two ways: by point and click in Bike, and by asking in claude.ai connected to Bike",
    bike: { video: "hero-point-and-click.mp4", poster: "hero-point-and-click.jpg", title: "Bike · Customer contracts", tag: "Point and click" },
    claude: { video: "hero-claude-ai.mp4", poster: "hero-claude-ai.jpg", title: "claude.ai · connected to Bike", tag: "In claude.ai" },
  },
];

function Layer({ v, cls }: { v: Side; cls: string }) {
  return (
    <div class={`hs-layer ${cls}`}>
      <div class="macbar"><i></i><i></i><i></i><span>{v.title}</span></div>
      <video src={`/site/${v.video}`} poster={`/site/${v.poster}`} autoplay muted loop playsinline preload="auto" aria-hidden="true"></video>
    </div>
  );
}

function HeroSet({ set }: { set: (typeof HERO_SETS)[number] }) {
  return (
    <div class="heroshot">
      <h2 class="setline">{set.heading}</h2>
      <div class="heroshot-win" data-split style="--split:50%" role="img" aria-label={set.label}>
        <Layer v={set.bike} cls="" />
        <Layer v={set.claude} cls="hs-claude" />
        <span class="hs-tag hs-left">{set.bike.tag}</span>
        <span class="hs-tag hs-right">{set.claude.tag}</span>
        <button type="button" class="hs-pause" aria-label="Pause the videos" aria-pressed="false">
          <svg class="i-pause" viewBox="0 0 24 24" width="14" height="14" fill="currentColor" aria-hidden="true"><rect x="6" y="5" width="4" height="14" rx="1" /><rect x="14" y="5" width="4" height="14" rx="1" /></svg>
          <svg class="i-play" viewBox="0 0 24 24" width="14" height="14" fill="currentColor" aria-hidden="true"><path d="M7 5v14l12-7z" /></svg>
        </button>
        <button type="button" class="hs-handle" role="slider" aria-label={`Show more of ${set.bike.tag.toLowerCase()} or of claude.ai`} aria-valuemin="0" aria-valuemax="100" aria-valuenow="50">
          <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 6-6 6 6 6" /><path d="m15 6 6 6-6 6" /></svg>
        </button>
      </div>
    </div>
  );
}

export function HeroShot() {
  return (
    <>
      {HERO_SETS.map((s) => <HeroSet set={s} />)}
      {raw(`<script>
document.querySelectorAll("[data-split]").forEach((box) => {
  const handle = box.querySelector(".hs-handle");
  const videos = box.querySelectorAll("video");
  videos.forEach((v) => { v.muted = true; v.play().catch(() => {}); });
  const pause = box.querySelector(".hs-pause");
  pause.addEventListener("pointerdown", (e) => e.stopPropagation());
  pause.addEventListener("click", () => {
    const stop = pause.getAttribute("aria-pressed") !== "true";
    pause.setAttribute("aria-pressed", String(stop));
    pause.setAttribute("aria-label", stop ? "Play the videos" : "Pause the videos");
    videos.forEach((v) => (stop ? v.pause() : v.play().catch(() => {})));
  });
  const set = (pct) => {
    pct = Math.max(0, Math.min(100, pct));
    box.style.setProperty("--split", pct + "%");
    handle.setAttribute("aria-valuenow", String(Math.round(pct)));
  };
  const at = (x) => { const r = box.getBoundingClientRect(); set(((x - r.left) / r.width) * 100); };
  let dragging = false;
  box.addEventListener("pointerdown", (e) => { dragging = true; box.setPointerCapture(e.pointerId); at(e.clientX); });
  box.addEventListener("pointermove", (e) => { if (dragging) at(e.clientX); });
  box.addEventListener("pointerup", () => { dragging = false; });
  box.addEventListener("pointercancel", () => { dragging = false; });
  handle.addEventListener("keydown", (e) => {
    const now = Number(handle.getAttribute("aria-valuenow"));
    const to = { ArrowLeft: now - 5, ArrowRight: now + 5, Home: 0, End: 100 }[e.key];
    if (to !== undefined) { set(to); e.preventDefault(); }
  });
});
</script>`)}
    </>
  );
}
