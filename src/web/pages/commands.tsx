// ⌘K (Bike 1's M21, F9): one box to go anywhere the person may go. Rows found by a few letters first, then apps and
// their sheets, the rows they add ("New contract"), and the pages. Everything listed is read as this person, so it never
// names what they couldn't open. ↑/↓ to move, Enter to go, Esc to close (scripts/commands.js).
import type { Child } from "hono/jsx";
import { canAtAll, titleOf } from "../../kernel/call.ts";
import { appsFor, asPerson, listRows } from "../../kernel/reads.ts";
import { Icon, SystemIcon } from "../icons.tsx";
import { company, person, type RouteDef } from "../routes.ts";
import { shellFor } from "./frame.tsx";

type Item = { label: string; detail?: string; href: string; icon: Child; group: string };

const ROWS_PER_SHEET = 5;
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
        const rows: Item[] = [];
        const out: Item[] = [];
        const actions: Item[] = [];
        for (const app of await appsFor(call)) {
          const color = shell.apps.find((a) => a.id === app.key)?.color ?? "currentColor";
          const icon = <Icon name={app.file.icon} size={15} color={color} />;
          if (matches(q, app.file.name)) out.push({ label: app.file.name, href: `/a/${app.key}`, icon, group: "Apps" });
          const sheets = [];
          for (const s of app.file.sheets.filter((x) => !x.parentSheet)) if (await canAtAll(call, app, s, "see")) sheets.push(s);
          for (const s of sheets.slice(1)) if (q.trim() && matches(q, s.name)) out.push({ label: s.name, detail: app.file.name, href: `/a/${app.key}?sheet=${s.id}`, icon, group: "Apps" });
          for (const s of sheets) {
            if (await canAtAll(call, app, s, "add")) {
              const label = s.addAction ?? `New ${s.row?.one ?? "row"}`;
              if (matches(q, label, app.file.name)) actions.push({ label, detail: app.file.name, href: `/a/${app.key}?sheet=${s.id}&new=1`, icon, group: "Do it yourself" });
            }
            if (q.trim().length < 2) continue;
            for (const r of await listRows(call, app.key, s.id, { search: q.trim(), limit: ROWS_PER_SHEET }))
              rows.push({ label: (await titleOf(call, app, s, r.data)) || s.name, detail: sheets.length > 1 ? `${app.file.name} · ${s.name}` : app.file.name, href: `/a/${app.key}?sheet=${s.id}&row=${r.id}`, icon: <Icon name="file-text" size={15} />, group: "Rows" });
          }
        }
        const pages: Item[] = [
          { label: "Home", href: "/home", icon: <SystemIcon page="home" size={15} />, group: "Go to" },
          { label: "Chats", href: "/chats", icon: <SystemIcon page="chats" size={15} />, group: "Go to" },
        ].filter((p) => matches(q, p.label));
        return [...rows, ...out, ...actions, ...pages];
      });
      return c.html(<CommandList items={items} />);
    },
  },
];
