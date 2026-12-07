// 1c's six boxes: typing moves on, Backspace moves back, a paste fills them all; the hidden `code` carries them.
document.addEventListener("DOMContentLoaded", () => {
  for (const group of document.querySelectorAll("[data-code-boxes]")) {
    const hidden = group.querySelector('input[type="hidden"]');
    const boxes = [...group.querySelectorAll('input:not([type="hidden"])')];
    const sync = () => (hidden.value = boxes.map((b) => b.value).join(""));
    const fill = (from, text) => {
      const clean = text.toUpperCase().replace(/[^A-Z0-9]/g, "");
      for (let i = 0; i < clean.length && from + i < boxes.length; i++) boxes[from + i].value = clean[i];
      boxes[Math.min(from + clean.length, boxes.length - 1)].focus();
      sync();
    };
    boxes.forEach((box, i) => {
      box.addEventListener("input", () => {
        const v = box.value;
        box.value = "";
        if (v) fill(i, v);
        else sync();
      });
      box.addEventListener("keydown", (e) => {
        if (e.key === "Backspace" && !box.value && i > 0) boxes[i - 1].focus();
      });
      box.addEventListener("paste", (e) => {
        e.preventDefault();
        fill(0, e.clipboardData.getData("text"));
      });
    });
  }
});
