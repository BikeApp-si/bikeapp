// The sidebar keeps where it was scrolled to (Dec 11): opening another app, or the list drawing itself again after a
// change, puts it back at the same place, kept for this tab. The first time, the open page's item is brought into view.
(() => {
  const KEY = "bike:sidebar-scroll";
  const nav = () => document.getElementById("sidebar-nav");
  let restoring = false;
  const restore = () => {
    const el = nav();
    if (!el || el.dataset.placed) return;
    el.dataset.placed = "1";
    const saved = sessionStorage.getItem(KEY);
    restoring = true;
    if (saved !== null) el.scrollTop = Number(saved);
    else el.querySelector('[aria-current="page"]')?.scrollIntoView({ block: "nearest" });
    requestAnimationFrame(() => (restoring = false));
  };
  document.addEventListener(
    "scroll",
    (e) => {
      if (!restoring && e.target instanceof Element && e.target.id === "sidebar-nav") sessionStorage.setItem(KEY, String(e.target.scrollTop));
    },
    true,
  );
  // Before the page goes, in case the last scroll event hasn't come yet.
  window.addEventListener("pagehide", () => {
    const el = nav();
    if (el) sessionStorage.setItem(KEY, String(el.scrollTop));
  });
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", restore);
  else restore();
  document.addEventListener("htmx:afterSettle", restore);
})();
