// ⌘K (Bike 1's M21, F9): one box to go anywhere the person may go. Rows found by a few letters first, then apps and
// their sheets, the rows they add ("New contract"), and the pages. Everything listed is read as this person, so it never
// names what they couldn't open. ↑/↓ to move, Enter to go, Esc to close (scripts/commands.js).
import type { Child } from "hono/jsx";
import { commandIndex, findRows } from "../../kernel/commands.ts";
import { asPerson } from "../../kernel/reads.ts";
import type { SystemPage } from "../../lib/system-colors.ts";
import { Icon, SystemIcon } from "../icons.tsx";
import { company, person, type RouteDef } from "../routes.ts";
import { shellFor } from "./frame.tsx";

type Item = { label: string; detail?: string; href: string; icon: Child; group: string };

const PAGE_ICONS: Record<string, SystemPage> = { "/home": "home", "/inbox": "inbox", "/chats": "chats", "/people": "people", "/audit": "audit", "/ontology": "ontology", "/settings": "settings" };
const matches = (q: string, ...words: (string | undefined)[]) => {
  const t = q.trim().toLowerCase();
  return !t || words.some((w) => w?.toLowerCase().includes(t));
};

export function CommandList({ items }: { items: Item[] }) {
  if (!items.length) return <div class="px-2 py-6 text-center text-[15px] text-muted">Nothing found.</div>;
  return (
    <>
      {items.map((item, i) => (
        <>
          {i === 0 || items[i - 1]!.group !== item.group ? <div class="px-2 pt-2 pb-1 text-[12.5px] font-medium text-muted">{item.group}</div> : null}
          <a id={`command-${i}`} href={item.href} role="option" aria-selected={i === 0 ? "true" : "false"} class="flex h-9 cursor-pointer items-center gap-2.5 rounded-[6px] px-2 text-[15px] aria-selected:bg-active-nav">
            <span class="flex shrink-0 text-icon">{item.icon}</span>
            <span class="truncate text-ink">{item.label}</span>
            {item.detail ? <span class="truncate text-[14px] text-muted">{item.detail}</span> : null}
          </a>
        </>
      ))}
    </>
  );
}

export const commandRoutes: RouteDef[] = [
  {
    method: "get",
    path: "/commands",
    access: "person",
    partOf: "/home",
    handle: async (c, d) => {
      const q = c.req.query("q") ?? "";
      const shell = await shellFor(c, d);
      const items = await asPerson(d.sql, company(c).address, person(c).id, d.now(), async (call) => {
        const colorOf = (key: string | null) => shell.apps.find((a) => a.id === key)?.color ?? "currentColor";
        const index = await commandIndex(call);
        const rows: Item[] = (await findRows(call, q)).map((r) => ({
          label: r.title,
          detail: r.many ? `${r.app} · ${r.sheet}` : r.app,
          href: `/a/${r.appKey}?sheet=${r.sheetId}&row=${r.id}`,
          icon: <Icon name="file-text" size={15} />,
          group: "Rows",
        }));
        const out: Item[] = [];
        for (const app of index.apps) {
          const icon = <Icon name={app.icon} size={15} color={colorOf(app.key)} />;
          if (matches(q, app.name)) out.push({ label: app.name, href: `/a/${app.key}`, icon, group: "Apps" });
          for (const s of app.sheets.slice(1)) if (q.trim() && matches(q, s.name)) out.push({ label: s.name, detail: app.name, href: `/a/${app.key}?sheet=${s.id}`, icon, group: "Apps" });
        }
        const actions: Item[] = index.actions
          .filter((a) => matches(q, a.label, a.app))
          .map((a) => ({ label: a.label, detail: a.app, href: a.href, icon: <Icon name={a.icon} size={15} color={colorOf(a.appKey)} />, group: "Do it yourself" }));
        const pages: Item[] = index.pages
          .filter((p) => matches(q, p.label))
          .map((p) => ({ label: p.label, href: p.href, icon: <SystemIcon page={PAGE_ICONS[p.href]!} size={15} />, group: "Go to" }));
        return [...rows, ...out, ...actions, ...pages];
      });
      return c.html(<CommandList items={items} />);
    },
  },
];
