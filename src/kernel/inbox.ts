// The Inbox (Bike 1's M31), from Bike 1's server/kernel/inbox.ts, in three tabs, each only ever about rows the person
// may see now:
// - To do: Waiting on me, the same read as the sidebar's counts and the morning email.
// - Waiting on others: the rows they sent that a rule asked someone else about, until that wait ends.
// - Updates: what others did to the rows they sent, are named in (a person column) or were asked about, read from the
//   change sets as the row's own History reads them (a rule's sentence only to admins), newest first. Change sets
//   after they last opened Updates are new. Their own changes are left out, and an import sends nothing.
import type postgres from "postgres";
import type { Sheet } from "../appfile/file.ts";
import { displayValue, formatDate, formatMoney, type Formats } from "../lib/format.ts";
import { callFormats } from "./settings.ts";
import { q } from "../tables/ddl.ts";
import { canAtAll, may, titleOf, tryLoad, type Call, type Data } from "./call.ts";
import { whenIn } from "./history.ts";
import { asPerson } from "./reads.ts";
import { runKey } from "./rule-set.ts";
import { tableOf, type LoadedApp } from "./setup.ts";
import { stepColumn, submitterOf } from "./steps.ts";
import { waitingFor, type WaitingItem } from "./waiting.ts";

export type Who = { company: string; person: string; now?: Date };

export type WaitingOnOthers = {
  app: string;
  appName: string;
  sheetId: string;
  rowId: string;
  title: string;
  on: string; // who it waits on
  label: string | null; // "Approve or decline"
  step: string | null;
  since: Date;
};

export type Update = {
  id: string; // the change set and the row (and ":rule" for what a rule did), so one change set on two rows reads twice
  at: Date;
  when: string; // "Oct 23, 3:00 PM"
  who: string; // a person's name, "A rule", "Maya Chen's agent" or "Bike"
  byRule: boolean;
  app: string;
  appName: string;
  sheetId: string;
  rowId: string;
  title: string;
  text: string;
  isNew: boolean;
};

const AT_MOST = 100;

export const toDo = (sql: postgres.Sql, who: Who): Promise<WaitingItem[]> => waitingFor(sql, who.company, who.person, { at: who.now });

// A row's title as the list shows it (as Waiting on me says it).
async function titleFor(call: Call, app: LoadedApp, sheet: Sheet, data: Data): Promise<string> {
  const col = sheet.columns.find((c) => c.id === sheet.titleColumn);
  if (col && ["money", "money_range", "number", "date", "datetime"].includes(col.type)) return displayValue(col, data[col.id], {}, await callFormats(call));
  return titleOf(call, app, sheet, data);
}

// A change keeps its app by key, a wait by id: either finds it.
const sheetIn = (call: Call, app: string, sheet: string) => {
  const a = call.setup.apps.find((x) => x.id === app || x.key === app);
  const s = a?.file.sheets.find((x) => x.id === sheet);
  return a && s ? { app: a, sheet: s } : null;
};

// The rows of every sheet the person may see at all that they added or a person column names them in, as one query
// (checked exactly, row by row, after).
async function maybeMine(call: Call): Promise<string> {
  const parts: string[] = [];
  for (const app of call.setup.apps)
    for (const sheet of app.file.sheets) {
      if (!(await canAtAll(call, app, sheet, "see"))) continue;
      const cols = sheet.columns.filter((c) => c.type === "person").map((c) => ` or ${q(c.id)} = $1`);
      parts.push(`select __id as id from ${tableOf(call.setup, app, sheet)} where __created_by = $1${cols.join("")}`);
    }
  return parts.length ? parts.join(" union all ") : "select null::uuid as id where false";
}

// The rows of these that came in through an import: an admin moving data in isn't asking for anything.
async function importedOf(call: Call, ids: string[]): Promise<Set<string>> {
  if (!ids.length) return new Set();
  const s = q(call.setup.schema);
  const rows = await call.tx.unsafe<{ row_id: string }[]>(
    `select distinct c.row_id from ${s}.changes c join ${s}.change_sets cs on cs.id = c.change_set where c.op = 'add' and cs.way = 'import' and c.row_id = any($1)`,
    [ids as never],
  );
  return new Set(rows.map((r) => r.row_id));
}

// Who sent a row (decided Nov 7): the person its creator column names; otherwise whoever added it, unless it came in
// through an import, which sends nothing.
function sentBy(sheet: Sheet, data: Data, createdBy: string | null, imported: boolean): string | null {
  if (sheet.columns.some((c) => c.type === "person" && c.default?.kind === "creator")) return submitterOf(sheet, data, createdBy);
  return imported ? null : createdBy;
}

type Loaded = { app: LoadedApp; sheet: Sheet; data: Data; createdBy: string | null };

// The row as it is now, when the person may see it.
async function seen(call: Call, app: string, sheetId: string, rowId: string): Promise<Loaded | null> {
  const t = sheetIn(call, app, sheetId);
  const row = t ? await tryLoad(call, t.app, t.sheet, rowId) : null;
  if (!t || !row || !(await may(call, t.app, t.sheet, "see", row))) return null;
  return { ...t, data: row.data, createdBy: row.createdBy };
}

export async function waitingOnOthers(sql: postgres.Sql, who: Who): Promise<WaitingOnOthers[]> {
  return asPerson(sql, who.company, who.person, who.now ?? new Date(), async (call) => {
    const s = q(call.setup.schema);
    const open = await call.tx.unsafe<{ app: string; sheet: string; row_id: string; person: string; label: string | null; created_at: Date }[]>(
      `select app, sheet, row_id, person, label, created_at from ${s}.waits
       where cleared_at is null and person <> $1 and row_id in (${await maybeMine(call)}) order by created_at, seq`,
      [who.person],
    );
    const imported = await importedOf(call, [...new Set(open.map((w) => w.row_id))]);
    const items: WaitingOnOthers[] = [];
    for (const w of open) {
      const r = await seen(call, w.app, w.sheet, w.row_id);
      if (!r || sentBy(r.sheet, r.data, r.createdBy, imported.has(w.row_id)) !== who.person) continue;
      const col = stepColumn(r.sheet);
      items.push({
        app: r.app.id,
        appName: r.app.file.name,
        sheetId: r.sheet.id,
        rowId: w.row_id,
        title: await titleFor(call, r.app, r.sheet, r.data),
        on: call.setup.people.get(w.person)?.name ?? "Someone",
        label: w.label,
        step: (col && r.sheet.steps?.find((x) => x.id === r.data[col.id])?.name) ?? null,
        since: w.created_at,
      });
    }
    return items;
  });
}

// A stored value as people read it (as a row's History says it).
function shown(call: Call, sheet: Sheet, columnId: string, v: unknown, f: Formats): string {
  if (v === null || v === undefined || v === "") return "—";
  const c = sheet.columns.find((x) => x.id === columnId);
  if (c?.type === "money" && typeof v === "number") return formatMoney(v, f);
  if ((c?.type === "date" || c?.type === "datetime") && typeof v === "string") return c.type === "datetime" ? displayValue(c, v, {}, f) : formatDate(v.slice(0, 10), f);
  if (c?.type === "choice") return c.options?.find((o) => o.id === v)?.name ?? String(v);
  if (c?.type === "person") return call.setup.people.get(String(v))?.name ?? "Someone";
  if (c?.type === "link") return "a row";
  if (c?.type === "days" && typeof v === "number") return `${v} ${v === 1 ? "day" : "days"}`;
  return typeof v === "object" ? JSON.stringify(v) : String(v);
}

const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

type ChangeRead = { change_set: string; row_id: string; op: string; before: Data | null; after: Data | null; by_rule: boolean; bulk: number };

// One change of a row in words, as its History says it.
function sentences(call: Call, sheet: Sheet, c: ChangeRead, f: Formats): string[] {
  if (c.op === "add") return ["Created"];
  if (c.op === "delete") return ["Deleted"];
  const before = c.before ?? {};
  const after = c.after ?? {};
  const out: string[] = [];
  const stepCol = stepColumn(sheet)?.id;
  const step = (id: unknown) => sheet.steps?.find((x) => x.id === id)?.name ?? String(id ?? "");
  if (stepCol && !same(before[stepCol], after[stepCol])) out.push(before[stepCol] ? `Moved from ${step(before[stepCol])} to ${step(after[stepCol])}` : `Moved to ${step(after[stepCol])}`);
  const changed = sheet.columns.filter((col) => col.type !== "step" && col.type !== "computed" && !same(before[col.id], after[col.id]));
  if (changed.length && c.bulk > 1) out.push(`${changed.map((col) => col.name).join(", ")} changed, with others`);
  else if (changed.length) out.push(changed.map((col) => `${col.name} ${shown(call, sheet, col.id, before[col.id], f)} → ${shown(call, sheet, col.id, after[col.id], f)}`).join(" · "));
  return out;
}

export async function updatesFor(sql: postgres.Sql, who: Who): Promise<Update[]> {
  return asPerson(sql, who.company, who.person, who.now ?? new Date(), async (call) => {
    const me = who.person;
    const admin = !!call.setup.people.get(me)?.admin;
    const s = q(call.setup.schema);
    // The newest change sets (not imports) on rows they may be part of: others' changes, and what rules did, read
    // newest first, so a busy company still reads only a page. Whether they are part of the row is checked after.
    const pairs = await call.tx.unsafe<{ change_set: string; seq: string; at: Date; who: string | null; agent: string | null; app: string; sheet: string; row_id: string }[]>(
      `with mine as (${await maybeMine(call)} union select row_id from ${s}.waits where person = $1)
       select distinct cs.id as change_set, cs.seq, cs.at, cs.who, cs.agent, c.app, c.sheet, c.row_id
       from ${s}.changes c join ${s}.change_sets cs on cs.id = c.change_set
       where c.row_id in (select id from mine) and cs.way <> 'import' and (c.by_rule or cs.who is distinct from $1)
       order by cs.seq desc limit ${AT_MOST * 3}`,
      [me],
    );
    // An admin also reads what a rule did that changed nothing (it asked someone).
    const asked = admin
      ? await call.tx.unsafe<{ change_set: string; seq: string; at: Date; who: string | null; agent: string | null; app: string; row_id: string }[]>(
          `with mine as (${await maybeMine(call)} union select row_id from ${s}.waits where person = $1)
           select distinct cs.id as change_set, cs.seq, cs.at, cs.who, cs.agent, r.app, r.row_id
           from ${s}.rule_runs r join ${s}.change_sets cs on cs.id = r.change_set
           where r.row_id in (select id from mine) and cs.way <> 'import' and r.did not like 'nothing%'
           order by cs.seq desc limit ${AT_MOST * 3}`,
          [me],
        )
      : [];
    const sheetOfRow = new Map(pairs.map((p) => [p.row_id, { app: p.app, sheet: p.sheet }]));
    // A rule run doesn't keep the row's sheet: its waits or its changes do.
    for (const a of asked)
      if (!sheetOfRow.has(a.row_id)) {
        const [w] = await call.tx.unsafe<{ sheet: string }[]>(
          `select sheet from (select sheet, 0 as k from ${s}.waits where row_id = $1 union all select sheet, 1 from ${s}.changes where row_id = $1) x order by k limit 1`,
          [a.row_id],
        );
        if (w) sheetOfRow.set(a.row_id, { app: a.app, sheet: w.sheet });
      }
    const sets = new Map<string, { change_set: string; seq: bigint; at: Date; who: string | null; agent: string | null; rows: Set<string> }>();
    for (const p of [...pairs, ...asked]) {
      const e = sets.get(p.change_set) ?? { change_set: p.change_set, seq: BigInt(p.seq), at: p.at, who: p.who, agent: p.agent, rows: new Set<string>() };
      e.rows.add(p.row_id);
      sets.set(p.change_set, e);
    }
    const ordered = [...sets.values()].sort((a, b) => (b.seq > a.seq ? 1 : b.seq < a.seq ? -1 : 0));
    if (!ordered.length) return [];

    // Of these rows, those the person is part of and may see now.
    const rowIds = [...sheetOfRow.keys()];
    const imported = await importedOf(call, rowIds);
    const waitedOn = new Set(
      (await call.tx.unsafe<{ row_id: string }[]>(`select distinct row_id from ${s}.waits where person = $1 and row_id = any($2)`, [me, rowIds as never])).map((r) => r.row_id),
    );
    const mine = new Map<string, Loaded & { title: string }>();
    for (const [rowId, where] of sheetOfRow) {
      const r = await seen(call, where.app, where.sheet, rowId);
      if (!r) continue;
      const named = r.sheet.columns.some((c) => c.type === "person" && r.data[c.id] === me);
      if (named || waitedOn.has(rowId) || sentBy(r.sheet, r.data, r.createdBy, imported.has(rowId)) === me) mine.set(rowId, { ...r, title: await titleFor(call, r.app, r.sheet, r.data) });
    }

    const setIds = ordered.map((e) => e.change_set);
    const ids = [...mine.keys()];
    const changes = await call.tx.unsafe<ChangeRead[]>(
      `select c.change_set, c.row_id, c.op, c.before, c.after, c.by_rule,
         (select count(distinct o.row_id)::int from ${s}.changes o where o.change_set = c.change_set and o.sheet = c.sheet and o.app = c.app and not o.by_rule) as bulk
       from ${s}.changes c where c.change_set = any($1) and c.row_id = any($2) order by c.n`,
      [setIds as never, ids as never],
    );
    const runs = admin
      ? await call.tx.unsafe<{ change_set: string; app: string; rule: string; row_id: string; did: string }[]>(
          `select change_set, app, rule, row_id, did from ${s}.rule_runs where change_set = any($1) and row_id = any($2) and did not like 'nothing%' order by n`,
          [setIds as never, ids as never],
        )
      : [];
    const ruleText = (app: string, rule: string) => call.setup.rules.find((e) => e.capabilityId === app && runKey(e) === rule)?.rule.text ?? "A rule";

    const [seenRow] = await call.tx.unsafe<{ seen_at: Date }[]>(`select seen_at from ${s}.inbox_seen where person = $1`, [me]);
    const seenAt = seenRow?.seen_at ?? null;
    const [company] = await call.tx.unsafe<{ time_zone: string }[]>(`select time_zone from ${s}.company`);
    const f = await callFormats(call);
    const when = whenIn(company?.time_zone ?? "UTC", call.ctx.today, f);

    const items: Update[] = [];
    for (const e of ordered) {
      const person = e.who ? (call.setup.people.get(e.who)?.name ?? "Someone") : "Bike";
      const byPerson = e.agent ? `${person}'s agent` : person;
      for (const rowId of e.rows) {
        const m = mine.get(rowId);
        if (!m) continue;
        const ofRow = changes.filter((c) => c.change_set === e.change_set && c.row_id === rowId);
        // What a rule did, newer than what set it off: its own words to admins, its changes of this row to others.
        const ruleTexts = admin
          ? runs.filter((r) => r.change_set === e.change_set && r.row_id === rowId).map((r) => `“${ruleText(r.app, r.rule)}”: ${r.did}`)
          : ofRow.filter((c) => c.by_rule).flatMap((c) => sentences(call, m.sheet, c, f));
        const ownTexts = e.who === me ? [] : ofRow.filter((c) => !c.by_rule).flatMap((c) => sentences(call, m.sheet, c, f));
        const parts: [boolean, string[]][] = [
          [true, ruleTexts],
          [false, ownTexts],
        ];
        for (const [byRule, texts] of parts) {
          if (!texts.length) continue;
          items.push({
            id: `${e.change_set}:${rowId}${byRule ? ":rule" : ""}`,
            at: e.at,
            when: when(e.at),
            who: byRule ? "A rule" : byPerson,
            byRule,
            app: m.app.id,
            appName: m.app.file.name,
            sheetId: m.sheet.id,
            rowId,
            title: m.title,
            text: texts.join(" · "),
            isNew: !seenAt || e.at > seenAt,
          });
          if (items.length === AT_MOST) return items;
        }
      }
    }
    return items;
  });
}

// Opening Updates: what's there now is no longer new. Not a change set (like a person's column choices).
export async function markUpdatesSeen(sql: postgres.Sql, who: Who): Promise<void> {
  await asPerson(sql, who.company, who.person, who.now ?? new Date(), async (call) => {
    await call.tx.unsafe(
      `insert into ${q(call.setup.schema)}.inbox_seen (person, seen_at) values ($1, $2) on conflict (person) do update set seen_at = excluded.seen_at`,
      [who.person, (who.now ?? new Date()).toISOString()],
    );
  });
}
