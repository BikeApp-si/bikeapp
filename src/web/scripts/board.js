// The board (F10): drag a card to another step's column to move it there. The move is asked of the server, which
// redraws the board; a move the kernel refuses leaves the card where it was, with the reason in the bar.
(() => {
  let dragged = null;
  document.addEventListener("dragstart", (e) => {
    const card = e.target.closest?.("[data-card]");
    if (!card) return;
    dragged = card;
    e.dataTransfer.effectAllowed = "move";
    e.dataTransfer.setData("text/plain", card.dataset.card);
  });
  document.addEventListener("dragend", () => {
    dragged = null;
    document.querySelectorAll("[data-lane].bg-primary-light").forEach((l) => l.classList.remove("bg-primary-light"));
  });
  document.addEventListener("dragover", (e) => {
    const lane = e.target.closest?.("[data-lane]");
    if (!lane || !dragged) return;
    e.preventDefault();
    lane.classList.add("bg-primary-light");
  });
  document.addEventListener("dragleave", (e) => {
    const lane = e.target.closest?.("[data-lane]");
    if (lane && !lane.contains(e.relatedTarget)) lane.classList.remove("bg-primary-light");
  });
  document.addEventListener("drop", (e) => {
    const lane = e.target.closest?.("[data-lane]");
    if (!lane || !dragged) return;
    e.preventDefault();
    lane.classList.remove("bg-primary-light");
    if (dragged.closest("[data-lane]") === lane) return;
    const board = lane.closest("[data-board]");
    const url = `${board.dataset.board}&row=${encodeURIComponent(dragged.dataset.card)}&step=${encodeURIComponent(lane.dataset.lane)}`;
    window.htmx.ajax("POST", url, { target: "#table", swap: "outerHTML" });
  });
})();
