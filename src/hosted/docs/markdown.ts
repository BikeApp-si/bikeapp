import type { Block } from "./pages.ts";

// The open Bike's own guides (hosted/export/repo/docs/*.md, the public repo's docs/) as docs-site blocks (O5b), so
// bikeapp.si/docs and the repo say the same: headings, paragraphs, lists (numbered ones keep their numbers around a
// command), code, and links. Inline `code`, **bold** and [links](…) stay in the text for the page to draw.

export type Parsed = { title: string; lead: string; blocks: Block[] };

// links: a guide's file name → the docs page it became ("update.md" → "/docs/update"). An anchor in the same page
// ("#https") or a file with no page keeps its words and loses the link.
export function markdownBlocks(md: string, links: Record<string, string> = {}): Parsed {
  const link = (text: string) =>
    text.replace(/\[([^\]]+)\]\(([^)]+)\)/g, (_, words: string, href: string) => {
      if (/^https?:\/\//.test(href)) return `[${words}](${href})`;
      const to = links[href.replace(/^\.\//, "").split("#")[0]!];
      return to ? `[${words}](${to})` : words;
    });
  const lines = md.split("\n");
  let title = "";
  const blocks: Block[] = [];
  let para: string[] = [];
  let list: { ordered: boolean; start: number; items: string[] } | null = null;
  const flushPara = () => {
    if (para.length) blocks.push({ kind: "p", text: link(para.join(" ")) });
    para = [];
  };
  const flushList = () => {
    if (list) blocks.push({ kind: "list", items: list.items.map(link), ...(list.ordered ? { ordered: true, start: list.start } : {}) });
    list = null;
  };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    const fence = /^(\s*)```/.exec(line);
    if (fence) {
      // A command, alone or inside a numbered step: the steps around it keep their numbers.
      flushPara();
      flushList();
      const code: string[] = [];
      const indent = fence[1]!.length;
      for (i++; i < lines.length && !/^\s*```/.test(lines[i]!); i++) code.push(lines[i]!.slice(indent));
      blocks.push({ kind: "code", text: code.join("\n") });
      continue;
    }
    if (line.startsWith("# ")) {
      title = line.slice(2).trim();
      continue;
    }
    if (line.startsWith("## ")) {
      flushPara();
      flushList();
      blocks.push({ kind: "h2", text: line.slice(3).trim() });
      continue;
    }
    const item = /^(\d+)\.\s+(.*)$/.exec(line) ?? /^-\s+(.*)$/.exec(line);
    if (item) {
      flushPara();
      const ordered = item.length === 3;
      const text = item[item.length - 1]!;
      if (!list || list.ordered !== ordered) {
        flushList();
        list = { ordered, start: ordered ? Number(item[1]) : 1, items: [] };
      }
      list.items.push(text);
      continue;
    }
    if (!line.trim()) {
      flushPara();
      continue;
    }
    // A list item's next line, indented under it; otherwise a paragraph's.
    if (list && /^\s+\S/.test(line) && !para.length) {
      list.items[list.items.length - 1] += ` ${line.trim()}`;
      continue;
    }
    flushList();
    para.push(line.trim());
  }
  flushPara();
  flushList();
  // The first paragraph leads the page.
  const first = blocks.findIndex((b) => b.kind === "p");
  const lead = first >= 0 ? (blocks.splice(first, 1)[0] as { text: string }).text : "";
  return { title, lead, blocks };
}
