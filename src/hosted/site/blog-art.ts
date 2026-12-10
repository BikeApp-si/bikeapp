// The blog's pictures, drawn in code (Dec 9): each post gets its own banner, drawn from what
// the post says, and its own social card with its title; posts without screenshots get figures drawn for them. Every
// date or number on a picture comes from the post itself. blog-images.ts renders these pages to files in site/files.
import { LOGO_PATH } from "./logo-path.ts";

// The deck's look: near-black ground, a red glow top left and a blue one bottom right, Geist, small mono labels.
const GROUND = "#05070D";
const TILE = "#0E1424";
const EDGE = "rgba(255,255,255,.14)";
const FAINT = "rgba(255,255,255,.08)";
const TEXT = "#E6ECF5";
const MUTED = "#8A99B0";
const BLUE = "#1E90FF";
const SKY = "#4AA8FF";
const GREEN = "#3DD68C";
const AMBER = "#F5A524";
const RED = "#FF4D6D";

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

type Opt = { fill?: string; stroke?: string; r?: number; dash?: boolean; w?: number; opacity?: number };
const box = (x: number, y: number, w: number, h: number, o: Opt = {}) =>
  `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${o.r ?? 10}" fill="${o.fill ?? TILE}" stroke="${o.stroke ?? EDGE}" stroke-width="${o.w ?? 1.5}"${o.dash ? ` stroke-dasharray="6 6"` : ""}${o.opacity != null ? ` opacity="${o.opacity}"` : ""}/>`;
type T = { size?: number; color?: string; weight?: number; mono?: boolean; anchor?: "start" | "middle" | "end" };
const text = (x: number, y: number, s: string, o: T = {}) =>
  `<text x="${x}" y="${y}" font-family="${o.mono ? "Geist Mono" : "Geist"}" font-size="${o.size ?? 16}" font-weight="${o.weight ?? 500}" fill="${o.color ?? TEXT}" text-anchor="${o.anchor ?? "start"}"${o.mono ? ` letter-spacing=".06em"` : ""}>${esc(s)}</text>`;
const line = (x1: number, y1: number, x2: number, y2: number, color = EDGE, w = 1.5, dash = false) =>
  `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${color}" stroke-width="${w}"${dash ? ` stroke-dasharray="5 6"` : ""}/>`;
const arrow = (x1: number, y1: number, x2: number, y2: number, color = SKY) =>
  `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${color}" stroke-width="2" marker-end="url(#head-${color.slice(1)})"/>`;
const curve = (x1: number, y1: number, x2: number, y2: number, color = SKY, opacity = 0.55) => {
  const mx = (x1 + x2) / 2;
  return `<path d="M${x1} ${y1} C${mx} ${y1} ${mx} ${y2} ${x2} ${y2}" fill="none" stroke="${color}" stroke-width="1.6" opacity="${opacity}"/>`;
};
const bar = (x: number, y: number, w: number, color = "rgba(255,255,255,.22)", h = 8) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${h / 2}" fill="${color}"/>`;
const dot = (x: number, y: number, r: number, color: string) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${color}"/>`;
const check = (x: number, y: number, color = GREEN) => `<path d="M${x - 7} ${y} l5 5 l10 -11" fill="none" stroke="${color}" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>`;
const defs = () =>
  `<defs>${[SKY, GREEN, AMBER, MUTED, BLUE].map((c) => `<marker id="head-${c.slice(1)}" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0 L10 5 L0 10z" fill="${c}"/></marker>`).join("")}</defs>`;
const svg = (w: number, h: number, body: string) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}">${defs()}${body}</svg>`;

// A row of a form or a table: a label bar and a value bar.
const row = (x: number, y: number, w: number, value: number, color = "rgba(255,255,255,.28)") => bar(x + 16, y, w * 0.32, "rgba(255,255,255,.16)") + bar(x + 16 + w * 0.4, y, value, color);

// The banners' drawings, 720 × 400, one per post.
const ART: Record<string, () => string> = {
  "customize-change-an-app-in-plain-words": () => {
    let s = box(20, 70, 280, 260, { r: 16 });
    s += box(40, 96, 200, 40, { r: 20, fill: "#16223A" }) + bar(60, 112, 150, "rgba(255,255,255,.35)");
    s += box(80, 152, 200, 40, { r: 20, fill: "#10345F", stroke: "rgba(74,168,255,.5)" }) + bar(100, 168, 140, SKY);
    s += box(40, 208, 220, 56, { r: 16, fill: "#16223A" }) + bar(60, 224, 170, "rgba(255,255,255,.3)") + bar(60, 242, 110, "rgba(255,255,255,.22)");
    s += box(40, 280, 240, 34, { r: 17, stroke: SKY }) + `<rect x="262" y="289" width="2" height="16" fill="${SKY}"/>`;
    s += curve(300, 200, 400, 200);
    s += box(400, 40, 300, 320, { r: 16 });
    const rows: [string, string?][] = [["Customer"], ["Value a year"], ["Renews on", GREEN], ["Notice days", GREEN], ["Owner", AMBER], ["Step"]];
    rows.forEach(([, c], i) => {
      const y = 70 + i * 46;
      if (c) s += box(412, y - 16, 276, 34, { r: 8, fill: c === GREEN ? "rgba(61,214,140,.12)" : "rgba(245,165,36,.12)", stroke: c === GREEN ? "rgba(61,214,140,.45)" : "rgba(245,165,36,.45)" });
      s += row(412, y - 4, 276, 120, c ?? "rgba(255,255,255,.28)");
    });
    s += text(420, 352, "NEW", { size: 12, mono: true, color: GREEN }) + text(470, 352, "CHANGED", { size: 12, mono: true, color: AMBER });
    return s;
  },
  "build-from-your-documents": () => {
    let s = "";
    [0, 1, 2].forEach((i) => {
      const x = 30 + i * 14, y = 70 + i * 22;
      s += box(x, y, 170, 220, { r: 10, fill: i === 2 ? "#141D31" : TILE });
    });
    for (let k = 0; k < 7; k++) s += bar(76, 150 + k * 20, k % 3 === 2 ? 70 : 110, "rgba(255,255,255,.22)", 6);
    s += text(76, 132, "POLICY.PDF", { size: 12, mono: true, color: MUTED });
    const tiles = [[440, 50], [580, 50], [440, 160], [580, 160], [440, 270], [580, 270]] as const;
    tiles.forEach(([x, y], i) => {
      s += curve(228, 200, x, y + 40, SKY, 0.4);
      s += box(x, y, 120, 84, { r: 12, fill: i < 4 ? "#10345F" : TILE, stroke: i < 4 ? "rgba(74,168,255,.6)" : EDGE, dash: i >= 4 });
      if (i < 4) s += bar(x + 16, y + 22, 50, SKY) + bar(x + 16, y + 42, 84, "rgba(255,255,255,.22)", 6) + bar(x + 16, y + 58, 60, "rgba(255,255,255,.22)", 6);
    });
    return s;
  },
  "agents-and-approvals": () => {
    let s = box(20, 150, 150, 100, { r: 50, fill: "#10345F", stroke: SKY }) + text(95, 207, "AGENT", { size: 15, mono: true, anchor: "middle", color: SKY });
    s += arrow(172, 200, 238, 200);
    s += box(244, 110, 210, 180, { r: 14 }) + text(262, 140, "PREVIEW", { size: 12, mono: true, color: MUTED });
    for (let k = 0; k < 4; k++) s += row(244, 162 + k * 28, 210, 70, k === 1 ? GREEN : "rgba(255,255,255,.28)");
    s += arrow(456, 200, 516, 200);
    s += `<circle cx="572" cy="200" r="50" fill="rgba(61,214,140,.12)" stroke="${GREEN}" stroke-width="2"/>` + check(572, 198);
    s += text(572, 280, "YOUR YES", { size: 13, mono: true, anchor: "middle", color: GREEN });
    s += line(95, 252, 95, 330, EDGE, 1.5, true) + line(95, 330, 572, 330, EDGE, 1.5, true) + line(572, 252, 572, 330, EDGE, 1.5, true);
    s += text(334, 352, "NOTHING CHANGES UNTIL THEN", { size: 12, mono: true, anchor: "middle", color: MUTED });
    return s;
  },
  "rules-what-happens-by-itself": () => {
    let s = "";
    const steps: [string, string][] = [["WHEN", "Approved"], ["IF", "Amount > limit"], ["THEN", "Add a row"]];
    steps.forEach(([k, v], i) => {
      const x = 20 + i * 240;
      s += box(x, 130, 200, 110, { r: 14, fill: i === 2 ? "#10345F" : TILE, stroke: i === 2 ? SKY : EDGE });
      s += text(x + 20, 166, k, { size: 13, mono: true, color: i === 2 ? SKY : MUTED }) + text(x + 20, 204, v, { size: 22, weight: 600 });
      if (i < 2) s += arrow(x + 202, 185, x + 238, 185);
    });
    s += text(20, 300, "ON A DATE · ON A SCHEDULE · WHEN SOMETHING HAPPENS", { size: 13, mono: true, color: MUTED });
    [0, 1, 2].forEach((k) => (s += box(470 + k * 18, 270 + k * 14, 200, 30, { r: 8, opacity: 1 - k * 0.25 })));
    return s;
  },
  "the-audit-log-and-undo": () => {
    let s = box(20, 40, 520, 320, { r: 16 });
    const who = ["Priya", "Agent", "Maya", "Wade", "Agent"];
    who.forEach((w, i) => {
      const y = 76 + i * 58;
      s += dot(52, y + 8, 6, i === 1 ? SKY : "rgba(255,255,255,.35)") + (i < 4 ? line(52, y + 16, 52, y + 58, FAINT) : "");
      s += text(76, y + 14, w, { size: 16, weight: 600, color: i === 1 ? SKY : TEXT }) + bar(170, y + 4, 200 - i * 20, "rgba(255,255,255,.22)") + text(510, y + 14, `${9 + i}:0${i}`, { size: 13, mono: true, anchor: "end", color: MUTED });
    });
    s += box(36, 128, 488, 52, { r: 10, fill: "rgba(30,144,255,.10)", stroke: "rgba(74,168,255,.5)" });
    s += `<path d="M600 150 a70 70 0 1 1 -20 60" fill="none" stroke="${AMBER}" stroke-width="3"/>` + `<path d="M592 136 l8 14 l-16 2z" fill="${AMBER}"/>`;
    s += text(640, 215, "UNDO", { size: 15, mono: true, anchor: "middle", color: AMBER });
    return s;
  },
  "accounts-books-whose-rules-never-bend": () => {
    let s = line(360, 40, 360, 330, EDGE, 2);
    s += text(180, 60, "DEBIT", { size: 14, mono: true, anchor: "middle", color: MUTED }) + text(540, 60, "CREDIT", { size: 14, mono: true, anchor: "middle", color: MUTED });
    const d = [180, 120, 60], c = [240, 120];
    let y = 90;
    d.forEach((w) => ((s += `<rect x="${340 - w}" y="${y}" width="${w}" height="40" rx="8" fill="#10345F" stroke="${SKY}"/>`), (y += 54)));
    y = 90;
    c.forEach((w) => ((s += `<rect x="380" y="${y}" width="${w}" height="40" rx="8" fill="rgba(61,214,140,.12)" stroke="${GREEN}"/>`), (y += 54)));
    s += line(120, 270, 600, 270, EDGE);
    s += text(180, 306, "360", { size: 26, weight: 600, anchor: "middle" }) + text(540, 306, "360", { size: 26, weight: 600, anchor: "middle" });
    s += text(360, 360, "EQUAL, ALWAYS", { size: 13, mono: true, anchor: "middle", color: GREEN });
    return s;
  },
  "reports-ask-about-your-data-in-words": () => {
    let s = box(20, 40, 680, 50, { r: 25, stroke: SKY }) + bar(48, 61, 380, "rgba(255,255,255,.35)") + `<rect x="440" y="56" width="2" height="18" fill="${SKY}"/>`;
    const h = [120, 170, 140, 210, 190, 250];
    h.forEach((v, i) => (s += `<rect x="${90 + i * 92}" y="${350 - v}" width="56" height="${v}" rx="8" fill="${i === 5 ? BLUE : "rgba(74,168,255,.28)"}"/>`));
    s += line(60, 352, 660, 352, EDGE);
    return s;
  },
  "everyday-work-point-and-click-for-everyone": () => {
    let s = box(20, 40, 440, 320, { r: 16 }) + text(44, 76, "NEW REQUEST", { size: 13, mono: true, color: MUTED });
    for (let k = 0; k < 5; k++) s += row(28, 108 + k * 40, 420, k === 2 ? 0 : 150);
    ["Vacation", "Sick", "Other"].forEach((p, i) => {
      const x = 200 + i * 86;
      s += box(x, 182, 78, 30, { r: 15, fill: i === 0 ? "#10345F" : TILE, stroke: i === 0 ? SKY : EDGE }) + text(x + 39, 202, p, { size: 13, anchor: "middle", color: i === 0 ? SKY : MUTED });
    });
    s += box(320, 312, 120, 34, { r: 8, fill: BLUE, stroke: BLUE }) + text(380, 334, "Create", { size: 15, weight: 600, anchor: "middle", color: "#fff" });
    s += `<path d="M268 190 l0 34 l9 -8 l7 15 l6 -3 l-7 -14 l12 -1z" fill="#fff" stroke="${GROUND}" stroke-width="1.5"/>`;
    s += text(500, 160, "NO AI", { size: 40, weight: 700, color: GREEN }) + text(500, 196, "FOR EVERYDAY WORK", { size: 13, mono: true, color: MUTED });
    return s;
  },
  "bike-for-a-professional-services-firm": () => {
    let s = "";
    const cols = ["Mon", "Tue", "Wed", "Thu", "Fri"];
    cols.forEach((d, i) => (s += text(170 + i * 100, 60, d.toUpperCase(), { size: 13, mono: true, anchor: "middle", color: MUTED })));
    const people = ["Client A", "Client B", "Internal"];
    const hours = [[6, 4, 8, 2, 5], [2, 4, 0, 6, 3], [0, 0, 0, 0, 0]];
    people.forEach((p, r) => {
      const y = 90 + r * 80;
      s += text(20, y + 34, p, { size: 15, weight: 600, color: r === 2 ? MUTED : TEXT });
      hours[r]!.forEach((h, i) => (s += box(130 + i * 100, y, 80, 56, { r: 10, fill: h ? "rgba(30,144,255,.12)" : TILE, stroke: h ? "rgba(74,168,255,.45)" : EDGE }) + (h ? text(170 + i * 100, y + 35, `${h}h`, { size: 17, weight: 600, anchor: "middle", color: SKY }) : "")));
    });
    s += text(20, 360, "HOURS → INVOICES", { size: 13, mono: true, color: MUTED }) + arrow(200, 355, 300, 355) + box(310, 334, 110, 36, { r: 8, fill: "rgba(61,214,140,.12)", stroke: GREEN }) + text(365, 358, "Invoice", { size: 14, anchor: "middle", color: GREEN });
    return s;
  },
  "bike-for-a-b2b-software-company-moving-sales-off-an-old-crm": () => {
    let s = box(20, 70, 170, 260, { r: 12, dash: true, stroke: "rgba(255,255,255,.25)", fill: "transparent" }) + text(105, 104, "OLD CRM", { size: 13, mono: true, anchor: "middle", color: MUTED });
    for (let k = 0; k < 6; k++) s += bar(44, 130 + k * 30, 120, "rgba(255,255,255,.14)", 10);
    s += curve(190, 200, 250, 200, SKY, 0.8);
    const stages = ["LEAD", "DEMO", "PROPOSAL", "WON"];
    stages.forEach((st, i) => {
      const x = 260 + i * 112;
      s += text(x + 50, 60, st, { size: 12, mono: true, anchor: "middle", color: i === 3 ? GREEN : MUTED });
      for (let k = 0; k < 4 - i; k++) s += box(x, 80 + k * 64, 100, 52, { r: 10, fill: i === 3 ? "rgba(61,214,140,.12)" : TILE, stroke: i === 3 ? GREEN : EDGE }) + bar(x + 14, 96 + k * 64, 58, i === 3 ? GREEN : "rgba(255,255,255,.3)", 6) + bar(x + 14, 112 + k * 64, 40, "rgba(255,255,255,.18)", 6);
    });
    return s;
  },
  "stack-1-one-node-service-pages-drawn-on-the-server": () => {
    let s = box(180, 30, 360, 340, { r: 20, fill: "rgba(30,144,255,.06)", stroke: SKY }) + text(360, 64, "ONE NODE SERVICE", { size: 14, mono: true, anchor: "middle", color: SKY });
    ["Pages", "Kernel", "MCP for agents", "Email in and out", "Jobs and rules"].forEach((m, i) => (s += box(210, 84 + i * 54, 300, 42, { r: 10, fill: i === 1 ? "#10345F" : TILE, stroke: i === 1 ? SKY : EDGE }) + text(360, 111 + i * 54, m, { size: 16, weight: 600, anchor: "middle" })));
    s += text(80, 120, "BROWSER", { size: 12, mono: true, anchor: "middle", color: MUTED }) + arrow(120, 130, 205, 130) + text(80, 230, "CLAUDE", { size: 12, mono: true, anchor: "middle", color: MUTED }) + arrow(120, 240, 205, 220);
    s += arrow(512, 300, 600, 300, GREEN) + `<ellipse cx="650" cy="282" rx="46" ry="14" fill="${TILE}" stroke="${GREEN}" stroke-width="1.5"/><path d="M604 282 v40 a46 14 0 0 0 92 0 v-40" fill="${TILE}" stroke="${GREEN}" stroke-width="1.5"/>` + text(650, 312, "PG", { size: 13, mono: true, anchor: "middle", color: GREEN });
    return s;
  },
  "stack-2-postgresql-real-tables-and-row-security": () => {
    let s = "";
    ["fernwood", "riverside", "kova"].forEach((c, i) => {
      const x = 20 + i * 236;
      s += box(x, 50, 210, 300, { r: 16, fill: i === 0 ? "rgba(30,144,255,.06)" : TILE, stroke: i === 0 ? SKY : EDGE }) + text(x + 105, 84, `SCHEMA ${c.toUpperCase()}`, { size: 12, mono: true, anchor: "middle", color: i === 0 ? SKY : MUTED });
      ["contracts", "requests", "journals"].forEach((t, k) => {
        const y = 106 + k * 78;
        s += box(x + 16, y, 178, 62, { r: 10 }) + text(x + 30, y + 24, t, { size: 14, weight: 600, mono: true });
        for (let r = 0; r < 3; r++) s += `<rect x="${x + 30 + r * 52}" y="${y + 36}" width="44" height="12" rx="3" fill="${i === 0 && r === 0 ? SKY : "rgba(255,255,255,.18)"}"/>`;
      });
    });
    return s;
  },
  // Week 2 (Dec 16–22).
  "the-inbox-and-waiting-on-me": () => {
    let s = box(20, 40, 160, 44, { r: 22, fill: "#10345F", stroke: SKY }) + text(100, 68, "To do", { size: 16, weight: 600, anchor: "middle" });
    s += box(190, 40, 200, 44, { r: 22 }) + text(290, 68, "Waiting on others", { size: 15, anchor: "middle", color: MUTED });
    s += box(400, 40, 140, 44, { r: 22 }) + text(470, 68, "Updates", { size: 15, anchor: "middle", color: MUTED });
    for (let k = 0; k < 4; k++) {
      const y = 112 + k * 62;
      s += box(20, y, 520, 50, { r: 10, fill: k === 0 ? "rgba(30,144,255,.10)" : TILE, stroke: k === 0 ? "rgba(74,168,255,.5)" : EDGE });
      s += bar(40, y + 15, 150 - k * 12, "rgba(255,255,255,.4)") + bar(40, y + 31, 240, "rgba(255,255,255,.16)", 6) + text(520, y + 31, "›", { size: 22, anchor: "end", color: MUTED });
    }
    s += `<circle cx="630" cy="170" r="54" fill="${BLUE}"/>` + text(630, 186, "18", { size: 44, weight: 700, anchor: "middle", color: "#fff" });
    s += text(630, 262, "WAITING ON ME", { size: 13, mono: true, anchor: "middle", color: SKY });
    return s;
  },
  "history-of-erp-5-india-from-the-bahi-khata-to-gst": () => {
    let s = box(30, 70, 220, 260, { r: 14, fill: "rgba(255,77,109,.14)", stroke: RED }) + line(140, 70, 140, 330, "rgba(255,77,109,.5)", 2);
    for (let k = 0; k < 6; k++) s += bar(50, 110 + k * 34, 70, "rgba(255,255,255,.22)", 6) + bar(158, 110 + k * 34, 70, "rgba(255,255,255,.22)", 6);
    s += curve(252, 200, 330, 200, SKY, 0.8);
    const parts: [string, string, number][] = [["CGST", "9%", 90], ["SGST", "9%", 168], ["IGST", "18%", 276]];
    parts.forEach(([k, v, y], i) => (s += box(340, y, 330, 64, { r: 12, fill: i === 2 ? "rgba(61,214,140,.12)" : "#10345F", stroke: i === 2 ? GREEN : SKY }) + text(364, y + 40, k, { size: 20, mono: true, color: i === 2 ? GREEN : SKY }) + text(650, y + 41, v, { size: 24, weight: 600, anchor: "end" })));
    s += text(505, 260, "OR", { size: 13, mono: true, anchor: "middle", color: MUTED });
    return s;
  },
  "email-replies-answer-bike-in-your-own-words": () => {
    let s = box(20, 60, 300, 230, { r: 14 }) + text(40, 92, "WHAT WAITS ON YOU", { size: 12, mono: true, color: MUTED });
    for (let k = 0; k < 4; k++) s += dot(46, 122 + k * 36, 5, SKY) + bar(62, 118 + k * 36, 200 - k * 20, "rgba(255,255,255,.28)");
    s += curve(322, 175, 400, 175, SKY, 0.8);
    s += box(400, 40, 300, 120, { r: 14, fill: "#10345F", stroke: SKY }) + text(420, 72, "YOUR REPLY", { size: 12, mono: true, color: SKY }) + text(420, 108, "Approve the first two,", { size: 17, weight: 600 }) + text(420, 134, "push the third to Friday", { size: 17, weight: 600 });
    s += box(400, 190, 300, 150, { r: 14 }) + text(420, 222, "BIKE ANSWERS", { size: 12, mono: true, color: GREEN });
    for (let k = 0; k < 3; k++) s += check(432, 254 + k * 30) + bar(452, 248 + k * 30, 140, "rgba(255,255,255,.28)") + text(680, 256 + k * 30, "Undo", { size: 13, anchor: "end", color: AMBER });
    return s;
  },
  "stack-3-htmx-and-alpine-the-parts-that-move": () => {
    let s = box(20, 40, 400, 320, { r: 16 }) + box(20, 40, 400, 44, { r: 16, fill: "#141D31" });
    s += dot(44, 62, 5, "rgba(255,255,255,.3)") + dot(62, 62, 5, "rgba(255,255,255,.3)") + dot(80, 62, 5, "rgba(255,255,255,.3)");
    for (let k = 0; k < 6; k++) s += bar(44, 110 + k * 22, k === 2 ? 120 : 200, "rgba(255,255,255,.16)", 8);
    s += box(44, 244, 352, 92, { r: 12, fill: "rgba(30,144,255,.12)", stroke: SKY, dash: true }) + bar(64, 266, 180, SKY) + bar(64, 290, 260, "rgba(255,255,255,.28)") + bar(64, 312, 200, "rgba(255,255,255,.28)");
    s += arrow(420, 290, 500, 290);
    s += box(500, 220, 200, 140, { r: 14, fill: "#10345F", stroke: SKY }) + text(600, 262, "SERVER", { size: 13, mono: true, anchor: "middle", color: SKY }) + text(600, 300, "One row", { size: 20, weight: 600, anchor: "middle" }) + text(600, 334, "ONLY THE PART", { size: 11, mono: true, anchor: "middle", color: MUTED });
    s += box(500, 60, 200, 110, { r: 14 }) + text(600, 102, "ALPINE", { size: 13, mono: true, anchor: "middle", color: GREEN }) + text(600, 140, "menus, toggles", { size: 15, anchor: "middle", color: MUTED });
    return s;
  },
  "the-board-and-saved-views": () => {
    let s = "";
    ["NEW", "CONFIRMED", "PACKED", "DONE"].forEach((st, i) => {
      const x = 20 + i * 132;
      s += text(x + 56, 60, st, { size: 12, mono: true, anchor: "middle", color: i === 3 ? GREEN : MUTED });
      for (let k = 0; k < 3 - (i % 2); k++) s += box(x, 80 + k * 70, 112, 58, { r: 10, fill: i === 1 && k === 0 ? "#10345F" : TILE, stroke: i === 1 && k === 0 ? SKY : EDGE }) + bar(x + 14, 96 + k * 70, 60, "rgba(255,255,255,.32)", 6) + bar(x + 14, 112 + k * 70, 80, "rgba(255,255,255,.16)", 6);
    });
    s += `<path d="M120 300 C 160 340, 200 300, 170 140" fill="none" stroke="${SKY}" stroke-width="2" stroke-dasharray="5 6" marker-end="url(#head-4AA8FF)"/>`;
    s += box(560, 80, 150, 40, { r: 20, fill: "#10345F", stroke: SKY }) + text(635, 106, "Active", { size: 15, anchor: "middle", color: SKY });
    s += box(560, 132, 150, 40, { r: 20 }) + text(635, 158, "Renewing soon", { size: 14, anchor: "middle", color: MUTED });
    s += box(560, 184, 150, 40, { r: 20 }) + text(635, 210, "Mine", { size: 14, anchor: "middle", color: MUTED });
    s += text(635, 260, "SAVED VIEWS", { size: 12, mono: true, anchor: "middle", color: MUTED });
    return s;
  },
  "bike-for-a-school": () => {
    let s = "";
    const apps = ["Admissions", "Classes and students", "Fees", "Attendance", "Report cards", "Staff leave"];
    apps.forEach((a, i) => {
      const x = 20 + (i % 3) * 232, y = 60 + Math.floor(i / 3) * 150;
      s += box(x, y, 210, 120, { r: 14, fill: i === 2 ? "#10345F" : TILE, stroke: i === 2 ? SKY : EDGE }) + text(x + 20, y + 40, a, { size: 17, weight: 600 });
      s += bar(x + 20, y + 62, 120, "rgba(255,255,255,.2)", 6) + bar(x + 20, y + 80, 90, "rgba(255,255,255,.2)", 6);
    });
    s += text(20, 370, "A READY SET, ADDED WITHOUT AI", { size: 13, mono: true, color: MUTED });
    return s;
  },
  "dashboards-from-a-prompt": () => {
    let s = box(20, 40, 680, 46, { r: 23, stroke: SKY }) + bar(48, 59, 340, "rgba(255,255,255,.35)") + `<rect x="400" y="54" width="2" height="18" fill="${SKY}"/>`;
    [0, 1, 2].forEach((i) => (s += box(20 + i * 230, 110, 210, 90, { r: 12 }) + bar(40 + i * 230, 132, 70, "rgba(255,255,255,.25)", 6) + text(40 + i * 230, 180, ["5", "₹1,71,500", "up 21%"][i]!, { size: 26, weight: 700, color: i === 2 ? GREEN : TEXT })));
    s += box(20, 220, 330, 150, { r: 12 });
    [60, 30, 30, 30].forEach((h, i) => (s += `<rect x="${50 + i * 74}" y="${350 - h * 1.8}" width="44" height="${h * 1.8}" rx="6" fill="${i === 0 ? BLUE : "rgba(74,168,255,.35)"}"/>`));
    s += box(370, 220, 330, 150, { r: 12 });
    for (let k = 0; k < 4; k++) s += bar(390, 246 + k * 30, 180, "rgba(255,255,255,.22)", 6) + bar(620, 246 + k * 30, 60, "rgba(255,255,255,.32)", 6);
    return s;
  },
  "stack-4-jobs-schedules-and-live-updates-on-postgres": () => {
    let s = `<ellipse cx="360" cy="90" rx="150" ry="34" fill="${TILE}" stroke="${GREEN}" stroke-width="1.5"/><path d="M210 90 v200 a150 34 0 0 0 300 0 v-200" fill="${TILE}" stroke="${GREEN}" stroke-width="1.5"/>`;
    ["the change", "its job", "its email"].forEach((t, i) => (s += box(250, 140 + i * 50, 220, 38, { r: 8, fill: i === 0 ? "#10345F" : "rgba(61,214,140,.10)", stroke: i === 0 ? SKY : GREEN }) + text(360, 165 + i * 50, t, { size: 15, weight: 600, anchor: "middle" })));
    s += text(360, 96, "ONE TRANSACTION", { size: 12, mono: true, anchor: "middle", color: GREEN });
    s += arrow(512, 200, 600, 200, GREEN) + box(604, 160, 100, 80, { r: 40, fill: "rgba(61,214,140,.12)", stroke: GREEN }) + text(654, 206, "worker", { size: 14, anchor: "middle" });
    s += `<circle cx="100" cy="200" r="70" fill="none" stroke="${MUTED}" stroke-width="2"/>` + line(100, 200, 100, 148, TEXT, 3) + line(100, 200, 138, 200, TEXT, 3) + text(100, 300, "EVERY HOUR", { size: 12, mono: true, anchor: "middle", color: MUTED });
    return s;
  },
  "the-ontology-how-your-company-runs-in-sentences": () => {
    const nodes: [number, number, string][] = [[360, 200, "People"], [140, 90, "Hiring"], [580, 90, "Onboarding"], [140, 310, "Spend"], [580, 310, "Accounts"], [360, 60, "Time off"], [360, 340, "Contracts"]];
    let s = "";
    nodes.slice(1).forEach(([x, y]) => (s += curve(360, 200, x, y, SKY, 0.45)));
    s += curve(140, 90, 580, 90, GREEN, 0.6) + curve(140, 310, 580, 310, GREEN, 0.6);
    nodes.forEach(([x, y, n], i) => (s += box(x - 70, y - 22, 140, 44, { r: 22, fill: i === 0 ? "#10345F" : TILE, stroke: i === 0 ? SKY : EDGE }) + text(x, y + 6, n, { size: 15, weight: 600, anchor: "middle" })));
    return s;
  },
  "history-of-erp-6-why-erp-projects-fail": () => {
    let s = line(30, 320, 690, 320, EDGE, 2);
    const plan = [[40, 300], [690, 120]] as const;
    s += `<line x1="${plan[0][0]}" y1="${plan[0][1]}" x2="${plan[1][0]}" y2="${plan[1][1]}" stroke="${GREEN}" stroke-width="2.5" stroke-dasharray="8 8"/>`;
    s += `<path d="M40 300 L200 260 L300 250 L380 290 L460 300 L540 230 L620 270 L690 250" fill="none" stroke="${RED}" stroke-width="3"/>`;
    s += dot(380, 290, 8, RED) + text(380, 352, "GO-LIVE", { size: 13, mono: true, anchor: "middle", color: RED });
    s += text(690, 104, "THE PLAN", { size: 13, mono: true, anchor: "end", color: GREEN }) + text(690, 236, "WHAT HAPPENED", { size: 13, mono: true, anchor: "end", color: RED });
    return s;
  },
  "who-sees-what-everyone-sees-only-their-part": () => {
    let s = "";
    for (let k = 0; k < 6; k++) {
      const y = 50 + k * 52;
      const mine = k === 1 || k === 4;
      s += box(20, y, 380, 40, { r: 8, fill: mine ? "rgba(61,214,140,.12)" : TILE, stroke: mine ? GREEN : EDGE, opacity: mine ? 1 : 0.5 }) + bar(40, y + 16, mine ? 200 : 160, mine ? GREEN : "rgba(255,255,255,.18)");
    }
    s += `<rect x="470" y="150" width="200" height="150" rx="18" fill="${TILE}" stroke="${SKY}" stroke-width="2"/><path d="M510 150 v-40 a60 60 0 0 1 120 0 v40" fill="none" stroke="${SKY}" stroke-width="10"/>`;
    s += dot(570, 214, 14, SKY) + `<rect x="564" y="220" width="12" height="40" rx="5" fill="${SKY}"/>` + text(570, 340, "CHECKED TWICE", { size: 13, mono: true, anchor: "middle", color: SKY });
    return s;
  },
  "bike-for-a-trading-company-in-india": () => {
    let s = "";
    const steps = ["New", "Confirmed", "Packed", "Dispatched", "Delivered"];
    steps.forEach((st, i) => {
      const x = 20 + i * 140;
      s += box(x, 70, 120, 50, { r: 25, fill: i === 4 ? "rgba(61,214,140,.12)" : TILE, stroke: i === 4 ? GREEN : EDGE }) + text(x + 60, 101, st, { size: 14, weight: 600, anchor: "middle", color: i === 4 ? GREEN : TEXT });
      if (i < 4) s += arrow(x + 121, 95, x + 139, 95);
    });
    s += arrow(640, 122, 640, 190, GREEN) + box(500, 196, 200, 140, { r: 14, fill: "rgba(61,214,140,.10)", stroke: GREEN }) + text(520, 228, "DRAFT INVOICE", { size: 12, mono: true, color: GREEN });
    s += row(500, 254, 200, 60) + row(500, 280, 200, 50) + text(520, 320, "IGST 18%", { size: 15, weight: 600, color: GREEN });
    [0, 1, 2, 3].forEach((k) => (s += box(30 + k * 100, 220 + (k % 2) * 30, 84, 84, { r: 8, fill: "#1A2338", stroke: AMBER }) + line(30 + k * 100, 262 + (k % 2) * 30, 114 + k * 100, 262 + (k % 2) * 30, "rgba(245,165,36,.5)")));
    return s;
  },
  "the-practice-copy-try-changes-first": () => {
    let s = box(30, 80, 260, 240, { r: 16, fill: "#10345F", stroke: SKY }) + text(160, 116, "YOUR COMPANY", { size: 13, mono: true, anchor: "middle", color: SKY });
    for (let k = 0; k < 5; k++) s += bar(56, 144 + k * 30, 200 - k * 14, "rgba(255,255,255,.3)");
    s += arrow(296, 200, 410, 200);
    s += box(420, 80, 260, 240, { r: 16, dash: true, stroke: AMBER, fill: "rgba(245,165,36,.06)" }) + text(550, 116, "PRACTICE", { size: 13, mono: true, anchor: "middle", color: AMBER });
    for (let k = 0; k < 5; k++) s += bar(446, 144 + k * 30, 200 - k * 14, k === 2 ? AMBER : "rgba(255,255,255,.22)");
    s += text(550, 352, "30 DAYS · NO EMAIL GOES OUT", { size: 12, mono: true, anchor: "middle", color: MUTED });
    return s;
  },
  "stack-5-testing-with-vitest-and-playwright": () => {
    let s = "";
    const layers: [string, number, string][] = [["FLOWS IN A BROWSER", 300, SKY], ["THE PAGES", 420, BLUE], ["THE KERNEL AND THE DATABASE", 540, GREEN], ["PURE RULES", 660, GREEN]];
    layers.forEach(([t, w, c], i) => {
      const y = 60 + i * 76;
      s += box(360 - w / 2, y, w, 60, { r: 12, fill: i === 0 ? "rgba(30,144,255,.12)" : TILE, stroke: c }) + text(360, y + 36, t, { size: 14, mono: true, anchor: "middle", color: c });
    });
    s += check(160, 90, GREEN) + check(560, 90, GREEN);
    return s;
  },
};

// The history series: one strip from the ledger to agents, its part lit.
const ERAS: [string, string][] = [["1900s", "Ledgers"], ["1950s", "Computers"], ["1970s", "MRP"], ["1980s", "MRP II"], ["1990s", "ERP"], ["2000s", "Online"], ["2010s", "Cloud"], ["2020s", "AI"]];
const PART_ERAS: Record<string, number[]> = {
  "history-of-erp-1-from-ledgers-to-mrp": [0, 1, 2],
  "history-of-erp-2-mrp-ii-and-the-birth-of-erp": [3, 4],
  "history-of-erp-3-erp-moves-online": [5, 6],
  "history-of-erp-4-the-ai-turn": [7],
};
function historyArt(lit: number[]) {
  let s = line(30, 200, 690, 200, EDGE, 2);
  ERAS.forEach(([y, n], i) => {
    const x = 50 + i * 88;
    const on = lit.includes(i);
    s += dot(x, 200, on ? 12 : 7, on ? BLUE : "rgba(255,255,255,.3)");
    if (on) s += `<circle cx="${x}" cy="200" r="24" fill="none" stroke="${SKY}" stroke-opacity=".35" stroke-width="2"/>`;
    s += text(x, i % 2 ? 260 : 156, y, { size: 15, mono: true, anchor: "middle", color: on ? SKY : MUTED });
    s += text(x, i % 2 ? 284 : 132, n, { size: 15, weight: 600, anchor: "middle", color: on ? TEXT : "rgba(230,236,245,.45)" });
  });
  return s;
}

export function hasArt(slug: string) {
  return slug in ART || slug in PART_ERAS;
}
export function art(slug: string): string {
  if (slug in PART_ERAS) return svg(720, 400, historyArt(PART_ERAS[slug]!));
  const f = ART[slug];
  if (!f) throw new Error(`${slug}: no banner drawing`);
  return svg(720, 400, f());
}

export type Fonts = { sans: string; mono: string };
const fontFaces = (fonts: Fonts) =>
  `@font-face{font-family:Geist;src:url(${fonts.sans}) format("woff2");font-weight:100 900}@font-face{font-family:'Geist Mono';src:url(${fonts.mono}) format("woff2");font-weight:100 900}`;
const glow = "background:radial-gradient(55% 60% at 12% 0%,rgba(255,30,70,.26),transparent 72%),radial-gradient(50% 60% at 92% 100%,rgba(30,144,255,.30),transparent 72%)," + GROUND;
const mark = (size: number) => `<svg width="${size}" height="${size}" viewBox="-28 -28 216 216"><rect x="-28" y="-28" width="216" height="216" rx="48" fill="${BLUE}"/><path d="${LOGO_PATH}" fill="#fff"/></svg>`;
const page = (fonts: Fonts, w: number, h: number, body: string) =>
  `<!DOCTYPE html><html><head><meta charset="utf-8"><style>${fontFaces(fonts)}*{box-sizing:border-box;margin:0}body{width:${w}px;height:${h}px;overflow:hidden;font-family:Geist;color:${TEXT};${glow}}</style></head><body>${body}</body></html>`;

// The banner at the top of a post and on its card: the drawing alone, no words (the page says the title), 1600 × 600.
export const bannerPage = (slug: string, fonts: Fonts) =>
  page(fonts, 1600, 600, `<div style="position:absolute;inset:0;display:flex;align-items:center;justify-content:center"><div style="width:936px;height:520px">${art(slug).replace('width="720" height="400"', 'width="936" height="520"')}</div></div><div style="position:absolute;right:40px;bottom:32px;opacity:.9">${mark(40)}</div>`);

// The card a link shows in LinkedIn, WhatsApp or Slack: the series, the title and the drawing, 1200 × 630.
export const ogPage = (slug: string, series: string, title: string, fonts: Fonts) =>
  page(
    fonts,
    1200,
    630,
    `<div style="position:absolute;left:64px;top:56px;display:flex;align-items:center;gap:14px">${mark(40)}<span style="font-size:24px;font-weight:600">Bike</span></div>
     <div style="position:absolute;left:64px;top:150px;width:560px">
       <div style="font-family:'Geist Mono';font-size:17px;letter-spacing:.1em;text-transform:uppercase;color:${SKY}">Blog · ${esc(series)}</div>
       <div style="margin-top:18px;font-size:${title.length > 70 ? 40 : title.length > 45 ? 46 : 54}px;line-height:1.1;font-weight:600;letter-spacing:-.025em">${esc(title)}</div>
     </div>
     <div style="position:absolute;right:28px;bottom:70px;width:540px;height:300px">${art(slug).replace('width="720" height="400"', 'width="540" height="300"')}</div>
     <div style="position:absolute;left:64px;bottom:48px;font-family:'Geist Mono';font-size:15px;letter-spacing:.08em;color:${MUTED}">BIKEAPP.SI/BLOG</div>`,
  );

// Figures inside a post, 720 wide: drawn for the post, with its own facts. Each is { file, height, body }.
export type Figure = { file: string; height: number; body: string };
const tl = (items: [string, string, boolean?][], from: number, to: number, h = 360) => {
  const x = (yr: number) => 40 + ((yr - from) / (to - from)) * 640;
  let s = line(30, 180, 690, 180, EDGE, 2);
  items.forEach(([yr, what, lit], i) => {
    const px = x(parseInt(yr, 10));
    const up = i % 2 === 0;
    const y2 = up ? 180 - 34 - (i % 4 === 0 ? 50 : 0) : 180 + 34 + (i % 4 === 1 ? 50 : 0);
    s += line(px, 180, px, y2, lit ? SKY : "rgba(255,255,255,.22)", 1.5) + dot(px, 180, lit ? 7 : 5, lit ? BLUE : "rgba(255,255,255,.45)");
    s += text(px, up ? y2 - 26 : y2 + 18, yr, { size: 13, mono: true, anchor: "middle", color: lit ? SKY : MUTED }) + text(px, up ? y2 - 8 : y2 + 36, what, { size: 14, weight: 600, anchor: "middle", color: lit ? TEXT : "rgba(230,236,245,.75)" });
  });
  return svg(720, h, s);
};
const flow = (steps: [string, string, string?][], note?: string) => {
  const w = 720 / steps.length;
  let s = "";
  steps.forEach(([k, v, c], i) => {
    const x = 10 + i * w;
    s += box(x, 70, w - 40, 120, { r: 14, fill: c ? "rgba(30,144,255,.10)" : TILE, stroke: c ?? EDGE }) + text(x + 16, 102, k, { size: 11, mono: true, color: c ?? MUTED });
    v.split("|").forEach((t, k2) => (s += text(x + 16, 136 + k2 * 22, t, { size: 16, weight: 600 })));
    if (i < steps.length - 1) s += arrow(x + w - 38, 130, x + w + 6, 130, c ?? SKY);
  });
  if (note) s += text(360, 240, note, { size: 13, mono: true, anchor: "middle", color: MUTED });
  return svg(720, 270, s);
};

export const FIGURES: Record<string, Figure[]> = {
  "history-of-erp-1-from-ledgers-to-mrp": [
    { file: "blog-history-1-timeline.png", height: 360, body: tl([["1951", "First business computer"], ["1960s", "Bills of materials on computers"], ["1972", "SAP founded", true], ["1975", "Orlicky’s MRP book", true], ["1977", "Oracle, J.D. Edwards"], ["1978", "Baan"]], 1948, 1981) },
    {
      file: "blog-history-1-mrp.png",
      height: 270,
      body: flow([["DEMAND", "100 tables"], ["BILL OF MATERIALS", "× 4 legs|= 400 legs"], ["ON HAND", "− 120 legs"], ["ORDER", "280 legs|2 weeks ahead", SKY]], "A WORKED EXAMPLE, MADE UP FOR THIS POST"),
    },
  ],
  "history-of-erp-2-mrp-ii-and-the-birth-of-erp": [
    { file: "blog-history-2-timeline.png", height: 360, body: tl([["1980", "MRP II named", true], ["1987", "PeopleSoft"], ["1988", "IBM AS/400"], ["1990", "“ERP” coined", true], ["1992", "SAP R/3"], ["1996", "FoxMeyer fails"], ["1999", "Hershey go-live"], ["2000", "The year 2000"]], 1978, 2002) },
    { file: "blog-history-2-loop.png", height: 270, body: flow([["PLAN", "What to make|and buy"], ["DO", "Orders released"], ["FEED BACK", "What really|happened", SKY], ["MONEY", "Costs, cash|and the books", GREEN]], "MRP II CLOSED THE LOOP, THEN ADDED THE MONEY") },
  ],
  "history-of-erp-3-erp-moves-online": [
    { file: "blog-history-3-timeline.png", height: 360, body: tl([["1992", "QuickBooks"], ["1998", "NetLedger (NetSuite)", true], ["1999", "Salesforce", true], ["2002", "Infor founded"], ["2005", "Oracle buys PeopleSoft"], ["2006", "Xero, Google Sheets"], ["2010", "ERPNext open source"], ["2014", "Odoo named"], ["2016", "Oracle buys NetSuite"]], 1990, 2018) },
    {
      file: "blog-history-3-buyers.png",
      height: 300,
      body: (() => {
        const buys: [string, string[]][] = [["Oracle", ["PeopleSoft, J.D. Edwards (2005)", "NetSuite (2016)"]], ["Microsoft", ["Great Plains (2001)", "Navision (2002)"]], ["Infor", ["Baan, via SSA Global (2006)", "Lawson (2011)"]], ["SAP", ["TopManage (2002)"]]];
        let s = "";
        buys.forEach(([who, what], i) => {
          const y = 20 + i * 70;
          s += box(10, y, 150, 50, { r: 10, fill: "#10345F", stroke: SKY }) + text(85, y + 31, who, { size: 17, weight: 600, anchor: "middle" });
          what.forEach((w, k) => (s += (k === 0 ? arrow(162, y + 25, 228, y + 25, MUTED) : "") + box(232 + k * 244, y + 6, 226, 38, { r: 8 }) + text(246 + k * 244, y + 31, w, { size: 13 })));
        });
        return svg(720, 300, s);
      })(),
    },
  ],
  "history-of-erp-4-the-ai-turn": [
    { file: "blog-history-4-timeline.png", height: 360, body: tl([["2020", "Many tools, no one picture"], ["2022", "ChatGPT", true], ["2023", "Copilot, Joule"], ["2024", "MCP", true]], 2019, 2025) },
    { file: "blog-history-4-loop.png", height: 270, body: flow([["AI PROPOSES", "A plan or|a change", SKY], ["THE SYSTEM CHECKS", "Rules, access,|the books"], ["A PERSON CONFIRMS", "Nothing runs|before", GREEN]], "WHERE BIKE FITS") },
  ],
  "reports-ask-about-your-data-in-words": [
    { file: "blog-reports-computed.png", height: 270, body: flow([["YOU ASK", "In words", SKY], ["THE AI WRITES", "A query, not|an answer"], ["BIKE CHECKS", "Every name,|your access"], ["BIKE ADDS UP", "Every figure,|from your rows", GREEN]], "NO NUMBER IN A REPORT COMES FROM AN AI") },
  ],
  "the-audit-log-and-undo": [
    { file: "blog-audit-undo.png", height: 270, body: flow([["A CHANGE", "Who, how,|before and after", SKY], ["UNDO", "Only if nothing|changed since", AMBER], ["A NEW CHANGE", "Its opposite,|checked the same"], ["THE RECORD", "Shows both,|only grows", GREEN]], "UNDO NEVER ERASES, AND NEVER OVERWRITES LATER WORK") },
  ],
  "stack-1-one-node-service-pages-drawn-on-the-server": [
    { file: "blog-stack-1-process.png", height: 400, body: art("stack-1-one-node-service-pages-drawn-on-the-server") },
    { file: "blog-stack-1-request.png", height: 270, body: flow([["CLICK", "A person|clicks", SKY], ["SERVER", "Draws the|HTML part"], ["HTMX", "Swaps it|into the page"], ["DONE", "No front-end|build", GREEN]], "PAGES DRAWN ON THE SERVER, HTMX FOR WHAT MOVES") },
  ],
  "stack-2-postgresql-real-tables-and-row-security": [
    { file: "blog-stack-2-schemas.png", height: 400, body: art("stack-2-postgresql-real-tables-and-row-security") },
    {
      file: "blog-stack-2-rows.png",
      height: 300,
      body: (() => {
        let s = text(20, 30, "ONE TABLE · TIME OFF", { size: 13, mono: true, color: MUTED });
        const rows: [string, boolean, boolean][] = [["Maya · 3 days", true, true], ["Arjun · 1 day", false, true], ["Riya · 2 days", false, true], ["Maya · 1 day", true, true]];
        rows.forEach(([r, maya], i) => {
          const y = 50 + i * 56;
          s += box(20, y, 300, 44, { r: 8 }) + text(36, y + 28, r, { size: 15, weight: 600 });
          s += box(380, y, 150, 44, { r: 8, fill: maya ? "rgba(61,214,140,.12)" : TILE, stroke: maya ? GREEN : FAINT, opacity: maya ? 1 : 0.4 }) + (maya ? check(455, y + 22) : "");
          s += box(560, y, 150, 44, { r: 8, fill: "rgba(30,144,255,.10)", stroke: SKY }) + check(635, y + 22, SKY);
        });
        s += text(455, 290, "MAYA SEES", { size: 12, mono: true, anchor: "middle", color: GREEN }) + text(635, 290, "HER MANAGER SEES", { size: 12, mono: true, anchor: "middle", color: SKY });
        return svg(720, 300, s);
      })(),
    },
  ],
  // Week 2 (Dec 16–22).
  "history-of-erp-5-india-from-the-bahi-khata-to-gst": [
    {
      file: "blog-history-5-timeline.png",
      height: 360,
      body: tl([["1986", "Tally’s start"], ["2005", "State VAT"], ["2009", "Tally.ERP 9"], ["2016", "UPI"], ["2017", "GST", true], ["2018", "E-way bills"], ["2020", "E-invoices", true], ["2023", "Audit trail rule", true], ["2025", "Two main rates"]], 1983, 2028),
    },
    {
      file: "blog-history-5-gst.png",
      height: 300,
      body: (() => {
        let s = text(20, 28, "A SALE OF ₹10,000 AT 18% GST", { size: 13, mono: true, color: MUTED });
        s += box(20, 50, 320, 220, { r: 14 }) + text(40, 84, "Within Kerala", { size: 18, weight: 600 }) + text(40, 108, "Kochi to Thrissur", { size: 14, color: MUTED });
        s += box(40, 130, 130, 110, { r: 10, fill: "#10345F", stroke: SKY }) + text(105, 168, "CGST 9%", { size: 14, mono: true, anchor: "middle", color: SKY }) + text(105, 210, "₹900", { size: 24, weight: 700, anchor: "middle" });
        s += box(190, 130, 130, 110, { r: 10, fill: "#10345F", stroke: SKY }) + text(255, 168, "SGST 9%", { size: 14, mono: true, anchor: "middle", color: SKY }) + text(255, 210, "₹900", { size: 24, weight: 700, anchor: "middle" });
        s += box(380, 50, 320, 220, { r: 14 }) + text(400, 84, "To another state", { size: 18, weight: 600 }) + text(400, 108, "Kochi to Coimbatore", { size: 14, color: MUTED });
        s += box(400, 130, 280, 110, { r: 10, fill: "rgba(61,214,140,.12)", stroke: GREEN }) + text(540, 168, "IGST 18%", { size: 14, mono: true, anchor: "middle", color: GREEN }) + text(540, 210, "₹1,800", { size: 24, weight: 700, anchor: "middle" });
        s += text(360, 294, "A WORKED EXAMPLE, MADE UP FOR THIS POST", { size: 12, mono: true, anchor: "middle", color: MUTED });
        return svg(720, 300, s);
      })(),
    },
  ],
  "email-replies-answer-bike-in-your-own-words": [
    { file: "blog-email-reply.png", height: 270, body: flow([["BIKE EMAILS YOU", "What waits|on you", SKY], ["YOU REPLY", "In your|own words"], ["THE AI READS IT", "Planned|changes only"], ["BIKE CHECKS", "Each change,|your access", GREEN]], "BIKE ANSWERS IN THE THREAD, WITH AN UNDO FOR EACH CHANGE") },
    {
      file: "blog-email-limits.png",
      height: 300,
      body: (() => {
        const cards: [string, string, string][] = [
          ["ONLY FROM YOU", "Its own reply address,|your From, your mail server", SKY],
          ["AT MOST", "20 changes a reply,|30 replies a day", SKY],
          ["NEVER BY EMAIL", "Deleting rows, Customize,|moving data, settings, people", AMBER],
          ["ON RECORD", "Marked as by email,|and each one undoable", GREEN],
        ];
        let s = "";
        cards.forEach(([k, v, c], i) => {
          const x = 10 + (i % 2) * 355, y = 10 + Math.floor(i / 2) * 145;
          s += box(x, y, 335, 125, { r: 14, stroke: c }) + text(x + 22, y + 36, k, { size: 12, mono: true, color: c });
          v.split("|").forEach((t, k2) => (s += text(x + 22, y + 72 + k2 * 26, t, { size: 17, weight: 600 })));
        });
        return svg(720, 300, s);
      })(),
    },
  ],
  "stack-3-htmx-and-alpine-the-parts-that-move": [
    { file: "blog-stack-3-swap.png", height: 270, body: flow([["CLICK", "A row,|a filter", SKY], ["HTMX ASKS", "For one part|of the page"], ["THE SERVER", "Checks the|page’s access"], ["SWAP", "The part,|already drawn", GREEN]], "A PART OF A PAGE IS CHECKED LIKE ITS PAGE") },
    {
      file: "blog-stack-3-three.png",
      height: 300,
      body: (() => {
        const cols: [string, string[], string][] = [
          ["HTMX", ["Asks the server", "for a new part", "and swaps it in"], SKY],
          ["ALPINE", ["Menus, toggles,", "Escape to close:", "no server at all"], GREEN],
          ["SERVER-SENT EVENTS", ["“These sheets", "changed”, never", "the values"], AMBER],
        ];
        let s = "";
        cols.forEach(([k, lines, c], i) => {
          const x = 10 + i * 240;
          s += box(x, 20, 220, 250, { r: 14, stroke: c }) + text(x + 20, 56, k, { size: 12, mono: true, color: c });
          lines.forEach((t, k2) => (s += text(x + 20, 104 + k2 * 30, t, { size: 17, weight: 600 })));
        });
        return svg(720, 300, s);
      })(),
    },
  ],
  "dashboards-from-a-prompt": [
    { file: "blog-dashboards-computed.png", height: 270, body: flow([["YOU DESCRIBE IT", "A dashboard|in words", SKY], ["THE AI PROPOSES", "Tiles, each|a query"], ["BIKE CHECKS", "Each query,|your apps"], ["EACH VIEWER", "Their own|numbers", GREEN]], "NOTHING IS SAVED UNTIL YOU CLICK SAVE") },
  ],
  "stack-4-jobs-schedules-and-live-updates-on-postgres": [
    { file: "blog-stack-4-outbox.png", height: 270, body: flow([["A CHANGE", "Rows, job|and emails", SKY], ["COMMIT", "All of it,|or none"], ["POSTGRES", "Wakes the|worker"], ["THE WORKER", "Runs it,|marks it done", GREEN]], "A JOB EXISTS ONLY IF ITS CHANGE DOES") },
    {
      file: "blog-stack-4-day.png",
      height: 300,
      body: (() => {
        let s = line(30, 150, 690, 150, EDGE, 2);
        for (let h = 0; h <= 12; h++) {
          const x = 40 + h * 52;
          s += line(x, 142, x, 158, "rgba(255,255,255,.35)", 1.5) + (h === 5 || h === 6 ? text(x, 182, `0${h + 1}:00`, { size: 11, mono: true, anchor: "middle", color: MUTED }) : "");
        }
        const at = (h: number) => 40 + (h - 1) * 52;
        s += box(at(6) - 90, 40, 180, 74, { r: 10, stroke: SKY }) + text(at(6), 68, "FROM 06:00", { size: 11, mono: true, anchor: "middle", color: SKY }) + text(at(6), 96, "Repeats, date rules", { size: 14, weight: 600, anchor: "middle" });
        s += line(at(6), 114, at(6), 142, SKY, 1.5);
        s += box(at(7) - 10, 206, 250, 74, { r: 10, stroke: GREEN }) + text(at(7) + 115, 234, "FROM 07:00", { size: 11, mono: true, anchor: "middle", color: GREEN }) + text(at(7) + 115, 262, "Morning emails, reports", { size: 14, weight: 600, anchor: "middle" });
        s += line(at(7), 158, at(7), 206, GREEN, 1.5);
        s += text(690, 30, "EVERY MINUTE: THE OUTBOX", { size: 11, mono: true, anchor: "end", color: AMBER });
        for (let m = 0; m < 60; m++) s += dot(40 + m * 10.8, 130, 1.6, "rgba(245,165,36,.6)");
        s += text(20, 296, "ONE COMPANY’S MORNING, IN ITS OWN TIME ZONE", { size: 11, mono: true, color: MUTED });
        return svg(720, 300, s);
      })(),
    },
  ],
  "the-ontology-how-your-company-runs-in-sentences": [
    {
      file: "blog-ontology-who-writes.png",
      height: 300,
      body: (() => {
        const cols: [string, string[], string][] = [
          ["BIKE WORKS OUT, WITH NO AI", ["Every connection between apps", "Sheets, steps and counts", "Who owns each app", "The checks on what the AI wrote"], GREEN],
          ["THE AI PUTS INTO WORDS", ["The opening paragraph", "How it all fits together", "Each app in a sentence", "What is worth a look"], SKY],
        ];
        let s = "";
        cols.forEach(([k, lines, c], i) => {
          const x = 10 + i * 355;
          s += box(x, 20, 335, 260, { r: 14, stroke: c }) + text(x + 22, 56, k, { size: 12, mono: true, color: c });
          lines.forEach((t, k2) => (s += (i === 0 ? check(x + 30, 100 + k2 * 44) : dot(x + 30, 100 + k2 * 44, 5, SKY)) + text(x + 52, 106 + k2 * 44, t, { size: 16, weight: 600 })));
        });
        return svg(720, 300, s);
      })(),
    },
  ],
  "history-of-erp-6-why-erp-projects-fail": [
    { file: "blog-history-6-timeline.png", height: 360, body: tl([["1996", "FoxMeyer"], ["1999", "Hershey"], ["2001", "Nike’s planning system", true], ["2008", "A lawsuit over a rollout"], ["2018", "Lidl stops its project", true], ["2019", "Revlon’s filing"], ["2022", "A city council’s go-live", true]], 1994, 2024) },
    { file: "blog-history-6-lessons.png", height: 270, body: flow([["SMALL STEPS", "Not one big|go-live", SKY], ["SEE IT FIRST", "A preview|first"], ["DATA CHECKED", "Nothing|guessed"], ["A WAY BACK", "Undo and|every version", GREEN]], "WHAT THE FAILURES TEACH") },
  ],
  "who-sees-what-everyone-sees-only-their-part": [
    { file: "blog-access-locks.png", height: 270, body: flow([["THE APP SAYS", "Roles and|scopes", SKY], ["BIKE CHECKS", "Every read|and write"], ["POSTGRES CHECKS", "Row security,|always on"], ["YOU SEE", "Only|your part", GREEN]], "THE SAME FOR SCREENS, REPORTS, THE AI AND AGENTS") },
    {
      file: "blog-access-scopes.png",
      height: 300,
      body: (() => {
        const cards: [string, string, number][] = [["Every row", "The people who run an area", 6], ["Only their own", "Rows that name them", 2], ["Their team’s", "Theirs and everyone below them", 4], ["Nothing", "Anyone the roles don’t name", 0]];
        let s = "";
        cards.forEach(([k, v, lit], i) => {
          const x = 10 + i * 178;
          s += box(x, 20, 162, 260, { r: 14, stroke: lit ? SKY : EDGE }) + text(x + 16, 54, k, { size: 16, weight: 600 });
          for (let r = 0; r < 6; r++) s += `<rect x="${x + 16}" y="${74 + r * 22}" width="130" height="14" rx="4" fill="${r < lit ? "rgba(74,168,255,.55)" : "rgba(255,255,255,.08)"}"/>`;
          const words = v.split(" ");
          const half = Math.ceil(words.length / 2);
          s += text(x + 16, 228, words.slice(0, half).join(" "), { size: 12.5, color: MUTED }) + text(x + 16, 248, words.slice(half).join(" "), { size: 12.5, color: MUTED });
        });
        return svg(720, 300, s);
      })(),
    },
  ],
  "the-practice-copy-try-changes-first": [
    {
      file: "blog-practice-copied.png",
      height: 300,
      body: (() => {
        const cols: [string, string[], string][] = [
          ["COPIED", ["People, apps and every version", "Rows, notes and saved views", "Dashboards and company rules", "The books, uploads, holidays"], GREEN],
          ["LEFT BEHIND", ["The Audit log", "Chats and reports", "Agents and their keys", "Emails waiting to go"], AMBER],
        ];
        let s = "";
        cols.forEach(([k, lines, c], i) => {
          const x = 10 + i * 355;
          s += box(x, 20, 335, 260, { r: 14, stroke: c }) + text(x + 22, 56, k, { size: 12, mono: true, color: c });
          lines.forEach((t, k2) => (s += (i === 0 ? check(x + 30, 100 + k2 * 44) : line(x + 24, 100 + k2 * 44, x + 38, 100 + k2 * 44, AMBER, 2.5)) + text(x + 52, 106 + k2 * 44, t, { size: 16, weight: 600 })));
        });
        return svg(720, 300, s);
      })(),
    },
  ],
  "stack-5-testing-with-vitest-and-playwright": [
    {
      file: "blog-stack-5-counts.png",
      height: 300,
      body: (() => {
        const rows: [string, string, number, string][] = [["Vitest test files", "240", 240, GREEN], ["Playwright flow files", "69", 69, SKY], ["Recordings replayed", "63", 63, AMBER], ["First Bike’s rules kept", "1,458 of 1,744", 1458, BLUE]];
        let s = text(20, 26, "ON DEC 10, 2026", { size: 12, mono: true, color: MUTED });
        rows.forEach(([k, v, n, c], i) => {
          const y = 48 + i * 60;
          const w = i === 3 ? (n / 1744) * 280 : (n / 240) * 280;
          s += text(20, y + 26, k, { size: 16, weight: 600 }) + `<rect x="270" y="${y + 8}" width="280" height="26" rx="6" fill="rgba(255,255,255,.06)"/><rect x="270" y="${y + 8}" width="${w}" height="26" rx="6" fill="${c}" opacity=".75"/>` + text(700, y + 27, v, { size: 14, mono: true, anchor: "end" });
        });
        return svg(720, 300, s);
      })(),
    },
    { file: "blog-stack-5-referee.png", height: 270, body: flow([["THE FIRST BIKE", "Its tests,|recorded", SKY], ["THE REPLAY", "Same writes,|Bike 2’s door"], ["COMPARE", "Same input,|same result?"], ["A DIFFERENCE", "Fixed,|or listed", GREEN]], "THE FIRST BIKE AS THE REFEREE") },
  ],
};

export const figurePage = (f: Figure, fonts: Fonts) =>
  page(fonts, 760, f.height + 40, `<div style="position:absolute;inset:20px">${f.body}</div>`);
