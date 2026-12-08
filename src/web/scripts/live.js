// Live updates: the page listens to its company's changes (server-sent events from /events) and tells its parts,
// which refresh themselves with HTMX (hx-trigger="bike:changed from:body"). The event says which sheets changed,
// never their values.
document.addEventListener("DOMContentLoaded", () => {
  const root = document.querySelector("[data-live]");
  if (!root || !window.EventSource) return;
  const source = new EventSource(root.getAttribute("data-live"));
  source.addEventListener("change", (e) => {
    const detail = JSON.parse(e.data);
    document.body.dispatchEvent(new CustomEvent("bike:changed", { detail }));
  });
});
