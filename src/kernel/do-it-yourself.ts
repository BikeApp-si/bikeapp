// Do it yourself (3a, 3a1, 12a), from Bike 1's actions.ts: every sheet with an add action that the person's roles let
// them add to, plus Add a person for admins. Their most used in the last 90 days first (counted from the change sets
// (by app key and sheet) and events), then sidebar order. No AI.
import { q } from "../tables/ddl.ts";
import { canAtAll, type Call } from "./call.ts";
import { appsFor } from "./reads.ts";
import type { LoadedApp } from "./setup.ts";

export type Action = { label: string; app: LoadedApp | null; sheet: string | null; href: string };

const DAYS_90 = 90 * 86_400_000;

export async function doItYourself(call: Call, now: Date): Promise<Action[]> {
  const found: (Action & { key: string })[] = [];
  for (const app of await appsFor(call))
    for (const sheet of app.file.sheets) {
      if (!sheet.addAction || sheet.kind === "lines" || !(await canAtAll(call, app, sheet, "add"))) continue;
      found.push({ key: `${app.key}:${sheet.id}`, label: sheet.addAction, app, sheet: sheet.id, href: `/a/${app.key}?sheet=${sheet.id}&new=1` });
    }
  if (call.setup.people.get(call.ctx.person)?.admin) found.push({ key: "person.added", label: "Add a person", app: null, sheet: null, href: "/people?new=1" });

  const s = q(call.setup.schema);
  const since = new Date(now.getTime() - DAYS_90).toISOString();
  const used = await call.tx.unsafe<{ key: string; n: number }[]>(
    `select c.app || ':' || c.sheet as key, count(*)::int as n from ${s}.changes c join ${s}.change_sets cs on cs.id = c.change_set
       where cs.who = $1 and cs.at >= $2 and c.op = 'add' and c.parent is null group by 1
     union all
     select 'person.added', count(*)::int from ${s}.events where who = $1 and at >= $2 and event = 'person.added'`,
    [call.ctx.person, since],
  );
  const count = new Map(used.map((u) => [u.key, u.n]));
  // Stable sort: equal counts keep sidebar order.
  return found
    .map((a, i) => ({ a, i, n: count.get(a.key) ?? 0 }))
    .sort((x, y) => y.n - x.n || x.i - y.i)
    .map(({ a: { key: _key, ...action } }) => action);
}
