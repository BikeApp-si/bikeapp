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
