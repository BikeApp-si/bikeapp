// What ⌘K can reach (Bike 1's M21): the person's apps and the sheets they see, the rows they add ("New contract", as
// Do it yourself, and Add a person for admins), the sidebar's pages they have, and rows found by a few letters. All
// read as the person, so ⌘K never names an app, sheet or row they couldn't open.
import { canAtAll, titleOf, type Call } from "./call.ts";
import { appsFor, listRows } from "./reads.ts";
import { stepColumn } from "./steps.ts";

export type CommandAction = { label: string; app: string; appKey: string | null; icon: string; href: string };
export type CommandIndex = {
  apps: { key: string; name: string; icon: string; sheets: { id: string; name: string }[] }[];
  actions: CommandAction[];
  pages: { label: string; href: string }[];
};
export type FoundRow = { id: string; title: string; appKey: string; app: string; icon: string; sheetId: string; sheet: string; step: string | null; many: boolean };

// The sidebar's pages, in its order; Audit log, Ontology and Settings are for admins (Chats is everyone's, F9).
const PAGES = [
  { label: "Home", href: "/home", all: true },
  { label: "Inbox", href: "/inbox", all: true },
  { label: "Chats", href: "/chats", all: true },
  { label: "People", href: "/people", all: true },
  { label: "Audit log", href: "/audit", all: false },
  { label: "Ontology", href: "/ontology", all: false },
  { label: "Settings", href: "/settings", all: false },
];

export async function commandIndex(call: Call): Promise<CommandIndex> {
  const apps: CommandIndex["apps"] = [];
  const actions: CommandAction[] = [];
  for (const app of await appsFor(call)) {
    const sheets = [];
    for (const s of app.file.sheets.filter((x) => !x.parentSheet)) {
      if (await canAtAll(call, app, s, "see")) sheets.push({ id: s.id, name: s.name });
      if (await canAtAll(call, app, s, "add"))
        actions.push({ label: s.addAction ?? `New ${s.row?.one ?? "row"}`, app: app.file.name, appKey: app.key, icon: app.file.icon, href: `/a/${app.key}?sheet=${s.id}&new=1` });
    }
    apps.push({ key: app.key, name: app.file.name, icon: app.file.icon, sheets });
  }
  const admin = call.setup.people.get(call.ctx.person)?.admin ?? false;
  if (admin) actions.push({ label: "Add a person", app: "People", appKey: null, icon: "users", href: "/people?new=1" });
  return { apps, actions, pages: PAGES.filter((p) => p.all || admin).map(({ label, href }) => ({ label, href })) };
}

const PER_SHEET = 3;
const AT_MOST = 12;

// Rows whose words match, from every sheet the person sees, through listRows (so own and team scopes hold).
// Lines are found through their document. Two letters at least.
export async function findRows(call: Call, q: string): Promise<FoundRow[]> {
  const text = q.trim();
  if (text.length < 2) return [];
  const out: FoundRow[] = [];
  for (const app of await appsFor(call)) {
    const sheets = [];
    for (const s of app.file.sheets.filter((x) => !x.parentSheet)) if (await canAtAll(call, app, s, "see")) sheets.push(s);
    for (const sheet of sheets) {
      const col = stepColumn(sheet);
      for (const r of await listRows(call, app.key, sheet.id, { search: text, limit: PER_SHEET })) {
        const step = col ? (sheet.steps?.find((s) => s.id === r.data[col.id])?.name ?? null) : null;
        const title = (await titleOf(call, app, sheet, r.data)) || `A ${sheet.row?.one ?? "row"}`;
        out.push({ id: r.id, title, appKey: app.key, app: app.file.name, icon: app.file.icon, sheetId: sheet.id, sheet: sheet.name, step, many: sheets.length > 1 });
        if (out.length >= AT_MOST) return out;
      }
    }
  }
  return out;
}
