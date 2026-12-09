// Better inputs (Bike 1's M16), on inputs the server drew with these marks; values are sent exactly as before.
// - data-money: an amount shows its thousands as it is typed ("12000" reads "12,000").
// - data-pills: a few choices as pills; arrows move and pick, a click picks (a required one stays picked).
// - data-person: a person picked from a list; ↓ opens it, typing searches, Enter picks.
// - data-date: a calendar beside a date; picking a day fills it, typing still works.
// - data-was: in a record's Edit, "Was …" under a changed value and the number of changes beside Save.
// - a new row's message goes once any of its values changes.
(() => {
  const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const LONG_MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

  // ---- Money ----
  const group = (digits, indian) => {
    if (!indian || digits.length <= 3) return digits.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
    const last = digits.slice(-3);
    return `${digits.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ",")},${last}`;
  };
  const formatMoney = (input) => {
    const raw = input.value;
    // Anything but an amount is left as typed, for the check to name.
    if (!/^\s*-?[\d,]*(\.\d*)?\s*$/.test(raw) || !/\d/.test(raw)) return;
    const caret = input.selectionStart ?? raw.length;
    const before = raw.slice(0, caret).replace(/[^\d.]/g, "").length;
    const neg = raw.trim().startsWith("-");
    const [int, dec] = raw.replace(/[^\d.]/g, "").split(".");
    const out = `${neg ? "-" : ""}${group(int.replace(/^0+(?=\d)/, ""), input.dataset.money === "indian")}${dec !== undefined ? `.${dec.slice(0, 2)}` : ""}`;
    if (out === raw) return;
    input.value = out;
    let seen = 0;
    let at = out.length;
    for (let i = 0; i < out.length; i++) {
      if (seen === before) {
        at = i;
        break;
      }
      if (/[\d.]/.test(out[i])) seen++;
    }
    input.setSelectionRange(at, at);
  };
  document.addEventListener("input", (e) => {
    if (e.target instanceof HTMLInputElement && e.target.matches("[data-money]")) formatMoney(e.target);
  });

  // ---- Pills ----
  const pick = (radio, keep) => {
    const group = radio.closest("[data-pills]");
    const hidden = group.querySelector("input[type=hidden]");
    const on = radio.getAttribute("aria-checked") === "true";
    const value = on && !keep && !group.hasAttribute("data-required") ? "" : radio.dataset.value;
    for (const r of group.querySelectorAll("[role=radio]")) {
      const picked = r.dataset.value === value;
      r.setAttribute("aria-checked", String(picked));
      r.tabIndex = picked || (!value && r === group.querySelector("[role=radio]")) ? 0 : -1;
    }
    hidden.value = value;
    hidden.dispatchEvent(new Event("change", { bubbles: true }));
  };
  document.addEventListener("click", (e) => {
    const radio = e.target instanceof Element ? e.target.closest("[data-pills] [role=radio]") : null;
    if (radio) pick(radio, false);
  });
  document.addEventListener("keydown", (e) => {
    const radio = e.target instanceof Element ? e.target.closest("[data-pills] [role=radio]") : null;
    if (!radio) return;
    const all = [...radio.closest("[data-pills]").querySelectorAll("[role=radio]")];
    const i = all.indexOf(radio);
    const to = e.key === "ArrowRight" || e.key === "ArrowDown" ? all[(i + 1) % all.length] : e.key === "ArrowLeft" || e.key === "ArrowUp" ? all[(i - 1 + all.length) % all.length] : null;
    if (to) {
      e.preventDefault();
      to.focus();
      pick(to, true);
    } else if (e.key === " ") {
      e.preventDefault();
      pick(radio, false);
    }
  });

  // ---- A person from a list ----
  const people = (root) => ({ button: root.querySelector("button[aria-haspopup=listbox]"), list: root.querySelector("[role=listbox]"), search: root.querySelector("input[type=search]"), hidden: root.querySelector("input[type=hidden]") });
  const options = (p) => [...p.list.querySelectorAll("[role=option]")].filter((o) => !o.hidden);
  const mark = (p, o) => {
    for (const x of p.list.querySelectorAll("[role=option]")) x.setAttribute("aria-selected", String(x === o));
    o?.scrollIntoView({ block: "nearest" });
  };
  const openList = (root) => {
    const p = people(root);
    p.list.parentElement.hidden = false;
    p.button.setAttribute("aria-expanded", "true");
    p.search.value = "";
    for (const o of p.list.querySelectorAll("[role=option]")) o.hidden = false;
    mark(p, options(p).find((o) => o.dataset.value === p.hidden.value) ?? options(p)[0]);
    p.search.focus();
  };
  const closeList = (root, focus) => {
    const p = people(root);
    p.list.parentElement.hidden = true;
    p.button.setAttribute("aria-expanded", "false");
    if (focus) p.button.focus();
  };
  const choose = (root, o) => {
    const p = people(root);
    p.hidden.value = o?.dataset.value ?? "";
    p.button.querySelector("[data-name]").textContent = o ? o.dataset.name : "—";
    p.hidden.dispatchEvent(new Event("change", { bubbles: true }));
    closeList(root, true);
  };
  document.addEventListener("click", (e) => {
    if (!(e.target instanceof Element)) return;
    const root = e.target.closest("[data-person]");
    for (const open of document.querySelectorAll("[data-person] [aria-expanded=true]")) if (open.closest("[data-person]") !== root) closeList(open.closest("[data-person]"), false);
    if (!root) return;
    const option = e.target.closest("[role=option]");
    if (option) return choose(root, option);
    if (e.target.closest("button[aria-haspopup=listbox]")) {
      e.preventDefault();
      if (people(root).button.getAttribute("aria-expanded") === "true") closeList(root, true);
      else openList(root);
    }
  });
  document.addEventListener("keydown", (e) => {
    const root = e.target instanceof Element ? e.target.closest("[data-person]") : null;
    if (!root) return;
    const p = people(root);
    const open = p.button.getAttribute("aria-expanded") === "true";
    if (!open) {
      if (e.target === p.button && (e.key === "ArrowDown" || e.key === "Enter" || e.key === " ")) {
        e.preventDefault();
        openList(root);
      }
      return;
    }
    const shown = options(p);
    const at = shown.findIndex((o) => o.getAttribute("aria-selected") === "true");
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      mark(p, shown[Math.max(0, Math.min(shown.length - 1, at + (e.key === "ArrowDown" ? 1 : -1)))]);
    } else if (e.key === "Enter") {
      e.preventDefault();
      e.stopPropagation();
      if (shown[at]) choose(root, shown[at]);
    } else if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      closeList(root, true);
    }
  });
  document.addEventListener("input", (e) => {
    const root = e.target instanceof Element ? e.target.closest("[data-person]") : null;
    if (!root || e.target.type !== "search") return;
    const p = people(root);
    const words = e.target.value.trim().toLowerCase();
    for (const o of p.list.querySelectorAll("[role=option]")) o.hidden = !!words && !o.textContent.toLowerCase().includes(words);
    mark(p, options(p)[0]);
  });

  // ---- Dates ----
  const parseDay = (text) => {
    const t = text.trim();
    let m = t.match(/^([A-Za-z]{3})[a-z]*\.? (\d{1,2}),? (\d{4})$/);
    if (m) return day(Number(m[3]), MONTHS.findIndex((x) => x.toLowerCase() === m[1].toLowerCase()), Number(m[2]));
    m = t.match(/^(\d{1,2}) ([A-Za-z]{3})[a-z]*\.? (\d{4})$/);
    if (m) return day(Number(m[3]), MONTHS.findIndex((x) => x.toLowerCase() === m[2].toLowerCase()), Number(m[1]));
    m = t.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (m) return day(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    return null;
  };
  const day = (y, mo, d) => (mo < 0 ? null : new Date(Date.UTC(y, mo, d)));
  const written = (d, style) => (style === "dmy" ? `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}` : `${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}, ${d.getUTCFullYear()}`);
  const nth = (n) => `${n}${n % 10 === 1 && n !== 11 ? "st" : n % 10 === 2 && n !== 12 ? "nd" : n % 10 === 3 && n !== 13 ? "rd" : "th"}`;
  const drawMonth = (box, input, month) => {
    const picked = parseDay(input.value);
    const y = month.getUTCFullYear();
    const mo = month.getUTCMonth();
    const first = new Date(Date.UTC(y, mo, 1)).getUTCDay();
    const days = new Date(Date.UTC(y, mo + 1, 0)).getUTCDate();
    box.innerHTML = "";
    const head = document.createElement("div");
    head.className = "mb-1 flex items-center justify-between";
    const nav = (label, delta, text) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "inline-flex size-7 cursor-pointer items-center justify-center rounded-[6px] text-muted hover:bg-fill hover:text-ink";
      b.setAttribute("aria-label", label);
      b.textContent = text;
      b.addEventListener("click", () => drawMonth(box, input, new Date(Date.UTC(y, mo + delta, 1))));
      return b;
    };
    const title = document.createElement("span");
    title.className = "text-[14px] font-medium";
    title.textContent = `${LONG_MONTHS[mo]} ${y}`;
    head.append(nav("Previous month", -1, "‹"), title, nav("Next month", 1, "›"));
    const grid = document.createElement("div");
    grid.className = "grid grid-cols-7 gap-0.5 text-center text-[13px]";
    for (const d of DAYS) {
      const h = document.createElement("span");
      h.className = "py-1 text-muted";
      h.textContent = d.slice(0, 2);
      grid.append(h);
    }
    for (let i = 0; i < first; i++) grid.append(document.createElement("span"));
    for (let n = 1; n <= days; n++) {
      const d = new Date(Date.UTC(y, mo, n));
      const on = picked && picked.getTime() === d.getTime();
      const b = document.createElement("button");
      b.type = "button";
      b.className = `h-8 cursor-pointer rounded-[6px] ${on ? "bg-primary text-white" : "hover:bg-fill"}`;
      b.setAttribute("aria-label", `${DAYS[d.getUTCDay()]}, ${LONG_MONTHS[mo]} ${nth(n)}, ${y}${on ? ", selected" : ""}`);
      b.textContent = String(n);
      b.addEventListener("click", () => {
        input.value = written(d, input.dataset.date);
        input.dispatchEvent(new Event("input", { bubbles: true }));
        input.dispatchEvent(new Event("change", { bubbles: true }));
        box.hidden = true;
        input.focus();
      });
      grid.append(b);
    }
    box.append(head, grid);
  };
  document.addEventListener("click", (e) => {
    if (!(e.target instanceof Element)) return;
    const button = e.target.closest("[data-calendar]");
    for (const box of document.querySelectorAll("[data-month]:not([hidden])")) if (!box.contains(e.target) && box.previousElementSibling !== button) box.hidden = true;
    if (!button) return;
    e.preventDefault();
    const box = button.nextElementSibling;
    const input = button.parentElement.querySelector("input[data-date]");
    if (!box.hidden) return void (box.hidden = true);
    const at = parseDay(input.value) ?? new Date();
    drawMonth(box, input, new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth(), 1)));
    box.hidden = false;
  });
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    const box = e.target instanceof Element ? e.target.closest("[data-month]") : null;
    if (box) {
      e.stopPropagation();
      box.hidden = true;
    }
  });

  // ---- Was … ----
  const valueOf = (el) => el.value;
  const changed = (form) => {
    let n = 0;
    for (const el of form.querySelectorAll("[data-was]")) {
      const note = form.querySelector(`[data-was-note="${el.name}"]`);
      const diff = valueOf(el) !== el.dataset.orig;
      if (diff) n++;
      if (note) {
        note.hidden = !diff;
        note.textContent = !diff ? "" : el.dataset.was ? `Was ${el.dataset.was}` : "Was empty";
      }
    }
    const count = form.querySelector("[data-changes]");
    if (count) count.textContent = n ? `${n} ${n === 1 ? "change" : "changes"}` : "";
  };
  const onEdit = (e) => {
    const form = e.target instanceof Element ? e.target.closest("form") : null;
    if (form?.querySelector("[data-was]")) changed(form);
    // A new row's refusal goes once it is answered differently.
    const row = e.target instanceof Element ? e.target.closest("#new-row") : null;
    if (row && e.type === "change") row.querySelector("[data-problem]")?.replaceChildren();
  };
  document.addEventListener("input", onEdit);
  document.addEventListener("change", onEdit);
})();
