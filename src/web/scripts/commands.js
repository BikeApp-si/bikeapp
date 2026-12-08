// ⌘K (pages/commands.tsx): ⌘K or Ctrl+K anywhere opens the box empty, again closes it; ↑/↓ move the pick, the mouse
// moves it too, Enter goes, Esc closes. The results are drawn on the server as this person.
(() => {
  const box = () => document.getElementById("commands");
  const input = () => box()?.querySelector("input");
  const options = () => [...(box()?.querySelectorAll("[role=option]") ?? [])];
  const pick = (el) => {
    for (const o of options()) o.setAttribute("aria-selected", o === el ? "true" : "false");
    if (el) (el.scrollIntoView({ block: "nearest" }), input()?.setAttribute("aria-activedescendant", el.id));
  };
  const show = (on) => {
    const b = box();
    if (!b) return;
    b.hidden = !on;
    if (!on) return;
    const i = input();
    i.value = "";
    i.focus();
    i.dispatchEvent(new Event("bike:open"));
  };
  document.addEventListener("keydown", (e) => {
    if (e.key.toLowerCase() === "k" && (e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey) {
      e.preventDefault();
      show(box()?.hidden ?? false);
      return;
    }
    if (!box() || box().hidden) return;
    const all = options();
    const at = all.findIndex((o) => o.getAttribute("aria-selected") === "true");
    if (e.key === "Escape") (e.preventDefault(), show(false));
    else if (e.key === "ArrowDown") (e.preventDefault(), pick(all[Math.min(at + 1, all.length - 1)]));
    else if (e.key === "ArrowUp") (e.preventDefault(), pick(all[Math.max(at - 1, 0)]));
    else if (e.key === "Enter" && all[at]) (e.preventDefault(), (location.href = all[at].href));
  });
  document.addEventListener("mousemove", (e) => {
    const o = e.target instanceof Element ? e.target.closest("#commands [role=option]") : null;
    if (o && o.getAttribute("aria-selected") !== "true") pick(o);
  });
  document.addEventListener("click", (e) => {
    // The sidebar's Search.
    if (e.target instanceof Element && e.target.closest("[data-open-commands]")) return show(true);
    if (e.target === box()) show(false);
  });
})();

// A part the kernel refused answers 400 with its reason in words: shown in the page's bar for 8 seconds.
document.addEventListener("htmx:responseError", (e) => {
  const xhr = e.detail.xhr;
  if (xhr.status !== 400 || !xhr.responseText) return;
  let bar = document.getElementById("refused");
  if (!bar) {
    bar = document.createElement("div");
    bar.id = "refused";
    bar.setAttribute("role", "status");
    bar.className = "fixed bottom-6 left-1/2 z-30 flex h-10 -translate-x-1/2 items-center rounded-[8px] bg-ink px-4 text-[14.5px] text-white shadow-[0_12px_32px_rgba(15,23,43,.24)]";
    document.body.appendChild(bar);
  }
  bar.textContent = xhr.responseText;
  bar.hidden = false;
  clearTimeout(bar.timer);
  bar.timer = setTimeout(() => (bar.hidden = true), 8000);
});
