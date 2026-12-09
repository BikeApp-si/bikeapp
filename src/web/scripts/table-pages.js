// The table a page at a time (G4): the server sends 100 rows, and the next as the last scrolls into view. A change
// made in the table, or another person's, draws it again with as many rows as were loaded, so the place isn't lost.
(() => {
  document.addEventListener("htmx:configRequest", (e) => {
    const elt = e.detail.elt;
    const table = document.getElementById("table");
    if (!table || !(elt instanceof Element)) return;
    // Writes from inside the table, and its own redraw; not a sort, a cell's editor or the next page.
    if (!(elt === table || e.detail.target === table || (e.detail.verb !== "get" && table.contains(elt)))) return;
    const loaded = table.querySelectorAll("tr[data-row]").length;
    if (loaded <= 100) return;
    e.detail.path += (e.detail.path.includes("?") ? "&" : "?") + `upto=${loaded}`;
  });
})();
