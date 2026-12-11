// The table by keyboard (F9): arrow keys move between cells, Enter opens the one in focus (its editor, or the row),
// Esc puts an editor away. After the table is redrawn, the cell that had focus has it again.
(() => {
  let last = null;
  const cells = (row) => [...row.querySelectorAll("td[data-cell]")];
  document.addEventListener("keydown", (e) => {
    const td = e.target instanceof HTMLElement && e.target.matches("td[data-cell]") ? e.target : null;
    if (!td) return;
    const row = td.parentElement;
    const at = cells(row).indexOf(td);
    let to = null;
    if (e.key === "ArrowRight") to = cells(row)[at + 1];
    else if (e.key === "ArrowLeft") to = cells(row)[at - 1];
    else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      let next = e.key === "ArrowDown" ? row.nextElementSibling : row.previousElementSibling;
      while (next && !next.querySelector("td[data-cell]")) next = e.key === "ArrowDown" ? next.nextElementSibling : next.previousElementSibling;
      if (next) to = cells(next)[at];
    }
    if (!to) return;
    e.preventDefault();
    to.focus();
  });
  // Every cell can take focus for moving; the editable ones say so themselves.
  const ready = (root) => root.querySelectorAll("td[data-cell]:not([tabindex])").forEach((td) => td.setAttribute("tabindex", "-1"));
  document.addEventListener("focusin", (e) => {
    const td = e.target instanceof HTMLElement ? e.target.closest("td[data-cell]") : null;
    if (td) last = td.id;
  });
  document.addEventListener("DOMContentLoaded", () => ready(document));
  document.addEventListener("htmx:afterSettle", () => {
    ready(document);
    const lost = !document.activeElement || document.activeElement === document.body;
    if (lost && last) document.getElementById(last)?.focus();
  });
})();

// Rows by keyboard (Bike 1's M21), when nothing that takes keys has focus: ↓ and ↑ pick a row, Enter opens it, x
// selects it, s opens its status menu. The picked row is kept for the page, so it is still picked when the panel
// closes (which loads the page again) and after the table is redrawn.
(() => {
  const PICKED = ["outline-2", "-outline-offset-2", "outline-primary"];
  const KEY = `bike:picked-row:${location.pathname}`;
  const rows = () => [...document.querySelectorAll("#table tbody tr[data-row]")];
  const picked = () => rows().find((r) => r.dataset.row === sessionStorage.getItem(KEY)) ?? null;
  const show = () => {
    for (const r of rows()) r.classList.remove(...PICKED);
    picked()?.classList.add(...PICKED);
  };
  const pick = (row) => {
    if (!row) return;
    sessionStorage.setItem(KEY, row.dataset.row);
    show();
    row.scrollIntoView({ block: "nearest" });
  };
  const busy = (t) => t instanceof HTMLElement && !!t.closest("input, textarea, select, [contenteditable], td[data-cell], [role=menu], [role=dialog], #commands, #panel");
  document.addEventListener("keydown", (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey || busy(e.target)) return;
    if (document.querySelector("aside#panel")) return;
    const all = rows();
    if (!all.length) return;
    const at = picked();
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const i = at ? all.indexOf(at) : -1;
      pick(e.key === "ArrowDown" ? all[Math.min(i + 1, all.length - 1)] : all[Math.max(i - 1, 0)]);
    } else if (!at) return;
    else if (e.key === "Enter") {
      e.preventDefault();
      at.querySelector("a[hx-get]")?.click();
    } else if (e.key === "x") {
      e.preventDefault();
      at.querySelector("input[name=row]")?.click();
    } else if (e.key === "s") {
      const menu = at.querySelector("button[aria-haspopup=menu]");
      if (!menu) return;
      e.preventDefault();
      menu.click();
      // The menu shows once Alpine has drawn it; its first item takes focus.
      setTimeout(() => menu.parentElement.querySelector("[role=menu] [role=menuitem]")?.focus(), 30);
    }
  });
  document.addEventListener("DOMContentLoaded", show);
  document.addEventListener("htmx:afterSettle", show);
})();

// A tree's folds (M28): a row's fold hides the rows under it, and shows them again as they were. Kept while the page
// is open, also when the table is redrawn.
(() => {
  const folded = new Set();
  const draw = () => {
    let hideBelow = Infinity;
    for (const tr of document.querySelectorAll("#table tbody tr[data-level]")) {
      const level = Number(tr.dataset.level);
      if (level <= hideBelow) hideBelow = Infinity;
      tr.hidden = level > hideBelow;
      const fold = tr.querySelector("[data-fold]");
      const shut = folded.has(tr.dataset.row);
      if (fold) {
        fold.setAttribute("aria-expanded", String(!shut));
        fold.setAttribute("aria-label", shut ? "Show the rows under it" : "Hide the rows under it");
      }
      if (shut && !tr.hidden && hideBelow === Infinity) hideBelow = level;
    }
  };
  document.addEventListener("click", (e) => {
    const fold = e.target instanceof Element ? e.target.closest("[data-fold]") : null;
    if (!fold) return;
    const id = fold.closest("tr").dataset.row;
    if (folded.has(id)) folded.delete(id);
    else folded.add(id);
    draw();
  });
  document.addEventListener("htmx:afterSettle", draw);
})();

// A linked row's card (M18): drawn into #hover-card when the mouse rests on the name, placed under it, and put away
// when the mouse leaves both the name and the card.
(() => {
  let away = 0;
  const box = () => document.getElementById("hover-card");
  const hide = () => {
    clearTimeout(away);
    away = setTimeout(() => {
      const b = box();
      if (b && !b.matches(":hover")) b.hidden = true;
    }, 200);
  };
  document.addEventListener("htmx:afterSwap", (e) => {
    const b = box();
    if (!b || e.detail.target !== b) return;
    const name = document.querySelector("[data-linked]:hover");
    if (!name) return;
    clearTimeout(away);
    const r = name.getBoundingClientRect();
    b.style.left = `${Math.max(8, Math.min(r.left, window.innerWidth - 296))}px`;
    b.style.top = `${r.bottom + 4 + 260 > window.innerHeight ? Math.max(8, r.top - 264) : r.bottom + 4}px`;
    b.hidden = false;
  });
  document.addEventListener("mouseout", (e) => {
    const from = e.target instanceof Element ? e.target.closest("[data-linked], #hover-card") : null;
    const to = e.relatedTarget instanceof Element ? e.relatedTarget.closest("[data-linked], #hover-card") : null;
    if (from && from !== to) hide();
  });
  document.addEventListener("mouseover", (e) => {
    if (e.target instanceof Element && e.target.closest("#hover-card")) clearTimeout(away);
  });
  document.addEventListener("htmx:beforeSwap", (e) => {
    if (e.detail.target?.id === "table") box()?.setAttribute("hidden", "");
  });
})();

// A column's width (Options › Columns, M21): its header's edge dragged; the width is kept for the person when let go.
document.addEventListener("pointerdown", (e) => {
  const edge = e.target instanceof Element ? e.target.closest("[data-resize]") : null;
  if (!edge) return;
  e.preventDefault();
  const th = edge.closest("th");
  const from = e.clientX;
  const start = th.getBoundingClientRect().width;
  let px = Math.round(start);
  const move = (m) => {
    px = Math.round(Math.min(800, Math.max(60, start + m.clientX - from)));
    th.style.width = th.style.minWidth = th.style.maxWidth = `${px}px`;
    // The column's cells hold their text to the new width too (app.tsx capsOf).
    if (th.dataset.cap) th.closest("table").style.setProperty(th.dataset.cap, `${px - 20}px`);
  };
  const up = () => {
    document.removeEventListener("pointermove", move);
    document.removeEventListener("pointerup", up);
    if (px !== Math.round(start)) htmx.ajax("POST", `${edge.dataset.resize}&px=${px}`, { target: th, swap: "none" });
  };
  document.addEventListener("pointermove", move);
  document.addEventListener("pointerup", up);
});

// A menu by keyboard: ↓ and ↑ move between its items, Home and End go to the first and last, Enter picks.
document.addEventListener("keydown", (e) => {
  const menu = e.target instanceof HTMLElement ? e.target.closest("[role=menu]") : null;
  if (!menu || !["ArrowDown", "ArrowUp", "Home", "End"].includes(e.key)) return;
  const items = [...menu.querySelectorAll("[role=menuitem]")];
  if (!items.length) return;
  e.preventDefault();
  const i = items.indexOf(document.activeElement);
  const to = e.key === "Home" ? 0 : e.key === "End" ? items.length - 1 : e.key === "ArrowDown" ? Math.min(i + 1, items.length - 1) : Math.max(i - 1, 0);
  items[to].focus();
});
