// A person's own chats (12a, 12b), from Bike 1's server/kernel/chat-list.ts: newest first, what each did, the apps it
// touched, when the last message came; and searching them by their words (m33-f). Nobody else's chats are listed.
import type postgres from "postgres";
import { dayIn, formatDay, US, type Formats } from "../lib/format.ts";
import { schemaFor } from "../tables/apply.ts";
import { q } from "../tables/ddl.ts";
import type { Chat, Who } from "./chats.ts";

type Db = postgres.TransactionSql | postgres.Sql;

// href: where it opens. did: "Report"; line (12a): what it did with a word more.
export type ChatRow = { id: string; href: string; title: string; did: string; line: string; apps: string[]; at: Date; when: string; day: string };

const short = (s: string) => (s.length > 60 ? `${s.slice(0, 57).trimEnd()}…` : s);
const S = (w: Who) => q(schemaFor(w.company));

// Where a chat opens: a Customize chat in its app's Customize tab, the Company rules chat in Ontology, the rest on Home.
export function chatHome(chat: Pick<Chat, "kind" | "apps" | "id">, appExists: (key: string) => boolean): string {
  if (chat.kind === "company") return "/ontology?tab=rules";
  const app = chat.apps[0];
  return chat.kind === "customize" && app && appExists(app) ? `/a/${app}?tab=customize` : `/home?chat=${chat.id}`;
}

// only: just these chats (a search's matches).
export async function listChats(tx: Db, w: Who, opts: { limit?: number; only?: string[]; timeZone?: string; formats?: Formats } = {}): Promise<ChatRow[]> {
  if (opts.only && !opts.only.length) return [];
  const list = await tx.unsafe<(Chat & { first: string | null; created: boolean })[]>(
    `select c.id, c.kind, c.title, c.apps, c.updated_at as "updatedAt",
       (select m.text from ${S(w)}.messages m where m.chat = c.id and m.from_ = 'person' and m.text <> '' order by m.seq limit 1) as first,
       exists (select 1 from ${S(w)}.plans p where p.chat = c.id and p.status = 'created') as created
     from ${S(w)}.chats c where c.author = $1 ${opts.only ? "and c.id = any($2::uuid[])" : ""} order by c.updated_at desc ${opts.limit ? `limit ${Number(opts.limit)}` : ""}`,
    opts.only ? [w.person, opts.only] : [w.person],
  );
  const apps = new Map((await tx.unsafe<{ key: string; name: string }[]>(`select a.key, v.file ->> 'name' as name from ${S(w)}.apps a join ${S(w)}.app_versions v on v.app = a.id and v.version = a.version`)).map((a) => [a.key, a.name]));
  const timeZone = opts.timeZone ?? "UTC";
  const today = dayIn(w.now ?? new Date(), timeZone);
  return list.map((c) => {
    const names = c.apps.map((k) => apps.get(k)).filter((n): n is string => !!n);
    const did =
      c.kind === "report" ? "Report"
      : c.kind === "customize" ? "Customized"
      : c.kind === "company" ? "Company rules"
      : c.kind === "task" ? "Task"
      : c.kind === "update" ? "Update from a note"
      : c.kind === "build" ? `${names.length} new ${names.length === 1 ? "app" : "apps"}`
      : c.created ? "New app"
      : "Plan";
    const more = c.kind === "report" || c.kind === "build" || c.kind === "task" || c.kind === "update" ?names.join(", ") : "";
    const t = stamp(c.updatedAt, timeZone, today, opts.formats);
    return { id: c.id, href: chatHome(c, (k) => apps.has(k)), title: c.title ?? short(c.first ?? "A chat"), did, line: more ? `${did} · ${more}` : did, apps: names, at: c.updatedAt, when: t.when, day: t.day };
  });
}

// A search's words as a full-text query: each word, the last one also as the start of a word ("engin" finds
// Engineering). Only letters and digits are kept, so nothing typed is read as query syntax.
export function searchQuery(text: string): string | null {
  const words = text.toLowerCase().match(/[\p{L}\p{N}]+/gu)?.slice(0, 8) ?? [];
  if (!words.length) return null;
  return words.map((w, i) => (i === words.length - 1 ? `${w}:*` : w)).join(" & ");
}

export type Match = { text: string; bold: boolean }[];
export type FoundChat = ChatRow & { match: Match | null };

const START = "\u0001";
const STOP = "\u0002";

function asMatch(headline: string): Match {
  const out: Match = [];
  for (const [i, part] of headline.replace(/\*\*/g, "").split(new RegExp(`[${START}${STOP}]`)).entries()) if (part) out.push({ text: part, bold: i % 2 === 1 });
  return out;
}

// Full text over the titles and messages of the person's own chats, newest first; for each, the latest message that
// matched, with the words marked.
export async function searchChats(tx: Db, w: Who, text: string, opts: { timeZone?: string; formats?: Formats } = {}): Promise<FoundChat[]> {
  const qy = searchQuery(text);
  if (!qy) return [];
  const found = await tx.unsafe<{ id: string; line: string | null }[]>(
    `select c.id, (
       select ts_headline('english', m.text, to_tsquery('english', $2), $3)
       from ${S(w)}.messages m where m.chat = c.id and m.search @@ to_tsquery('english', $2) order by m.seq desc limit 1
     ) as line
     from ${S(w)}.chats c
     where c.author = $1 and (c.search @@ to_tsquery('english', $2) or exists (select 1 from ${S(w)}.messages m where m.chat = c.id and m.search @@ to_tsquery('english', $2)))`,
    [w.person, qy, `StartSel=${START}, StopSel=${STOP}, MaxWords=22, MinWords=10, MaxFragments=1, FragmentDelimiter=" … "`],
  );
  const lines = new Map(found.map((f) => [f.id, f.line]));
  const rows = await listChats(tx, w, { only: [...lines.keys()], ...opts });
  return rows.map((r) => {
    const line = lines.get(r.id);
    return { ...r, match: line ? asMatch(line) : null };
  });
}

// "Today, 10:02" or "Oct 23, 16:40" (when), and "10:02" or "Oct 23" (day), in the company's time zone.
export function stamp(at: Date, timeZone: string, today: string, fmt: Formats = US): { when: string; day: string } {
  const time = new Intl.DateTimeFormat("en-US", { timeZone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(at);
  const date = formatDay(dayIn(at, timeZone), fmt);
  return dayIn(at, timeZone) === today ? { when: `Today, ${time}`, day: time } : { when: `${date}, ${time}`, day: date };
}

// The date lines inside a chat: above the first message of each day, once a chat is not all from today.
export function dateLines(list: { id: string; at: Date }[], timeZone: string, now: Date, fmt: Formats = US): Record<string, string> {
  const today = dayIn(now, timeZone);
  if (list.every((m) => dayIn(m.at, timeZone) === today)) return {};
  const out: Record<string, string> = {};
  let last = "";
  for (const m of list) {
    const day = dayIn(m.at, timeZone);
    if (day !== last) out[m.id] = stamp(m.at, timeZone, today, fmt).when;
    last = day;
  }
  return out;
}
