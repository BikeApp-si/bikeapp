// The Ontology (4e), the kernel's side, from Bike 1's server/kernel/ontology.ts. What prompt 6 may write from (each
// app's Customize text, the connections between apps and the counts, as the asking admin sees them), the check of
// what it wrote, the stored versions (every one kept, only added), and the page, which the kernel builds with no AI:
// every connection, each app in a sentence with its counts and owner. Where prompt 6 wrote nothing, the page reads
// from the files.
import { createHash } from "node:crypto";
import type postgres from "postgres";
import type { CapabilityFile } from "../appfile/file.ts";
import type { CompanyRule } from "../appfile/company.ts";
import { formatDay, US, type Formats } from "../lib/format.ts";
import { q } from "../tables/ddl.ts";
import type { Call } from "./call.ts";
import { KernelError } from "./company.ts";
import { renderCapabilityText } from "./customize/text.ts";
import { logEvent } from "./events.ts";
import { appsFor, asPerson } from "./reads.ts";
import type { Who } from "./saved-views.ts";
import { fromColumns, tableOf } from "./setup.ts";
import { isEmptyValue } from "./values.ts";

export type OntologyCapability = {
  id: string;
  name: string;
  icon: string;
  version: number;
  text: string; // its Customize text, as the kernel renders it
  sheets: number;
  steps: string; // "3 steps", "2 step flows", "" with none
  owner: string | null; // first name
  rows: number;
};
export type OntologyConnection = { key: string; from: string; to: string; reading: string };
export type OntologyInput = {
  company: { name: string; whatItDoes: string | null; people: number; teams: number };
  capabilities: OntologyCapability[];
  connections: OntologyConnection[];
  stats: {
    rules: number;
    withoutManager: string[]; // people whose manager isn't in People
    holidays: { count: number; pages: number[] };
    gaps: { capability: string; sheet: string; column: string; empty: number }[]; // required or choice columns some rows left empty
  };
  // The company's rules, each with where it applies; left out while there are none.
  companyRules?: { text: string; appliesTo: string[] }[];
};
export type OntologyWritten = {
  intro: string;
  paragraphs: string[];
  sentences: Record<string, string>; // app name → sentence
  phrases: Record<string, string>; // connection key → phrase
  worth: string[];
};
export type StoredOntology = { version: number; inputHash: string; written: OntologyWritten; writtenAt: Date };
// An app as a version of the Ontology read it: by id, its name then, and its file version.
export type OntologyRead = { id: string; name: string; version: number };
// What the coherence check found (written later, with the AI paths); it leads Worth a look.
export type CoherenceItem = { text: string; capabilities: string[] };

export const readOf = (input: OntologyInput): OntologyRead[] => input.capabilities.map((c) => ({ id: c.id, name: c.name, version: c.version }));

const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;
const lowerFirst = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);
const listOf = (names: string[]) => (names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names.at(-1)}` : (names[0] ?? ""));
const at = (w: Who) => w.now ?? new Date();
const S = (call: Call) => q(call.setup.schema);

function mustBeAdmin(call: Call) {
  if (!call.setup.people.get(call.ctx.person)?.admin) throw new KernelError("Only admins can do that.");
}

function stepsOf(file: CapabilityFile): string {
  const flows = file.sheets.filter((s) => s.steps?.length);
  if (!flows.length) return "";
  return flows.length === 1 ? plural(flows[0]!.steps!.length, "step") : `${flows.length} step flows`;
}

// Where one app starts or moves rows in another (a rule), or adds up another's rows (a total).
export function connectionsOf(order: string[], files: ReadonlyMap<string, CapabilityFile>): OntologyConnection[] {
  const out = new Map<string, OntologyConnection>();
  const add = (from: string, to: string, reading: string) => {
    const a = files.get(from)?.name;
    const b = files.get(to)?.name;
    // By name: the key goes to prompt 6, which never sees ids, and stays the same from one run to the next.
    const key = `${a} > ${b}`;
    if (a && b && from !== to && !out.has(key)) out.set(key, { key, from: a, to: b, reading });
  };
  for (const id of order) {
    const file = files.get(id)!;
    for (const rule of file.rules)
      for (const a of rule.actions)
        if ((a.kind === "create_row_in" || a.kind === "update_row_in") && a.target.capability && a.target.capability !== id)
          add(id, a.target.capability, `${lowerFirst(rule.reading.when)}, ${lowerFirst(rule.reading.then)}`);
    for (const s of file.sheets)
      for (const c of s.columns) {
        const sum = c.expr && typeof c.expr === "object" && "sumOf" in c.expr ? c.expr.sumOf : undefined;
        if (sum?.capability && sum.capability !== id) add(sum.capability, id, `${file.name} adds them up in ${c.name}`);
      }
  }
  return [...out.values()];
}

// Who made each app (who saved its first version): its owner, by first name.
async function ownersOf(call: Call, ids: string[]): Promise<Map<string, string | null>> {
  const found = await call.tx.unsafe<{ app: string; created_by: string | null }[]>(`select app, created_by from ${S(call)}.app_versions where version = 1 and app = any($1::text[])`, [ids]);
  const first = (id: string | null) => (id ? (call.setup.people.get(id)?.name.split(" ")[0] ?? null) : null);
  return new Map(found.map((f) => [f.app, first(f.created_by)]));
}

// What prompt 6 writes from, as the admin sees it; the same every time nothing changed.
export async function ontologyInput(sql: postgres.Sql, w: Who): Promise<OntologyInput> {
  return asPerson(sql, w.company, w.person, at(w), async (call) => {
    mustBeAdmin(call);
    const visible = await appsFor(call);
    const files = new Map(visible.map((a) => [a.id, a.file]));
    const personName = (id: string) => call.setup.people.get(id)?.name;
    const owners = await ownersOf(call, visible.map((a) => a.id));
    const capabilities: OntologyCapability[] = [];
    const gaps: OntologyInput["stats"]["gaps"] = [];
    for (const app of visible) {
      const file = app.file;
      // The Customize text, plus the columns each sheet works out (it leaves them out), so prompts 4 and 6 don't
      // read a rule's computed column as one that isn't there.
      const worksOut = file.sheets.flatMap((s) => {
        const names = s.columns.filter((x) => x.type === "computed").map((x) => x.name);
        return names.length ? [`${s.name} sheet works out: ${names.join(", ")}.`] : [];
      });
      const text = [
        ...renderCapabilityText(file, { capId: app.id, files, personName, viewerId: null, withoutForm: true })
          .filter((s) => !s.muted)
          .map((s) => `${s.heading}: ${s.lines.join(" ")}`),
        ...worksOut,
      ].join("\n");
      let rows = 0;
      for (const s of file.sheets) {
        const mine = (await call.tx.unsafe(`select * from ${tableOf(call.setup, app, s)}`)).map((r) => fromColumns(s, r));
        rows += mine.length;
        for (const col of s.columns.filter((x) => x.required || x.type === "choice")) {
          // A gap is a column some rows have and others don't; one empty on every row is one nothing has filled yet.
          const empty = mine.filter((d) => isEmptyValue(d[col.id])).length;
          if (empty && empty < mine.length) gaps.push({ capability: file.name, sheet: s.name, column: col.name, empty });
        }
      }
      capabilities.push({ id: app.id, name: file.name, icon: file.icon, version: app.version, text, sheets: file.sheets.length, steps: stepsOf(file), owner: owners.get(app.id) ?? null, rows });
    }
    const [co] = await call.tx.unsafe<{ name: string | null }[]>(`select name from ${S(call)}.company`);
    const [saved] = await call.tx.unsafe<{ rules: CompanyRule[] }[]>(`select rules from ${S(call)}.company_rules order by version desc limit 1`);
    const companyRules = (saved?.rules ?? []).map((r) => ({
      text: r.text,
      appliesTo: r.applications.filter((a) => files.has(a.capabilityId)).map((a) => `${files.get(a.capabilityId)!.name} · ${files.get(a.capabilityId)!.sheets.find((s) => s.id === a.trigger.sheet)?.name ?? ""}`),
    }));
    const people = [...call.setup.people.values()];
    // F16 build: the public holidays a build kept from the policies (holidays.ts), with their pages.
    const holidays = await call.tx.unsafe<{ page: number | null }[]>(`select page from ${S(call)}.holidays`);
    return {
      ...(companyRules.length ? { companyRules } : {}),
      // Teams are the manager chain's: one for each person someone reports to.
      company: { name: co?.name ?? "", whatItDoes: null, people: people.length, teams: new Set(people.map((p) => p.manager).filter(Boolean)).size },
      capabilities,
      connections: connectionsOf(
        visible.map((a) => a.id),
        files,
      ),
      stats: {
        rules: [...files.values()].reduce((n, f) => n + f.rules.length, 0),
        // A manager is always someone in People here.
        withoutManager: [],
        holidays: { count: holidays.length, pages: [...new Set(holidays.map((h) => h.page).filter((n): n is number => n !== null))].sort((a, b) => a - b) },
        gaps,
      },
    };
  });
}

export const hashOf = (input: OntologyInput) => createHash("sha256").update(JSON.stringify(input)).digest("hex");

// The check of prompt 6's answer: a sentence for each app and a phrase for each connection, by their names, and no
// number that isn't in what it was given (no invented count, amount or threshold).
export function checkOntology(w: OntologyWritten, input: OntologyInput): string[] {
  const problems: string[] = [];
  const names = new Set(input.capabilities.map((c) => c.name));
  for (const n of names) if (!w.sentences[n]?.trim()) problems.push(`Write one sentence for ${n}.`);
  for (const n of Object.keys(w.sentences)) if (!names.has(n)) problems.push(`"${n}" isn't an app; sentences are for ${[...names].join(", ")}.`);
  const keys = new Set(input.connections.map((c) => c.key));
  for (const k of Object.keys(w.phrases)) if (!keys.has(k)) problems.push(`"${k}" isn't one of the connections.`);
  if (w.worth.length > 3) problems.push("At most 3 worth a look items.");
  const given = new Set((JSON.stringify(input).match(/\d[\d,]*(?:\.\d+)?/g) ?? []).map((n) => n.replace(/,/g, "")));
  const said = [w.intro, ...w.paragraphs, ...Object.values(w.sentences), ...Object.values(w.phrases), ...w.worth].join(" ");
  for (const n of new Set((said.match(/\d[\d,]*(?:\.\d+)?/g) ?? []).map((x) => x.replace(/,/g, ""))))
    if (!given.has(n)) problems.push(`${n} isn't a number in the app texts or the counts; use only those.`);
  return problems;
}

type VersionRow = { version: number; input_hash: string; written: OntologyWritten; read: OntologyRead[]; written_at: Date; written_by: string | null };
const stored = (v: VersionRow): StoredOntology => ({ version: v.version, inputHash: v.input_hash, written: v.written, writtenAt: v.written_at });

// The current version (the newest kept), or null before the first.
export async function readOntology(sql: postgres.Sql, w: Who): Promise<StoredOntology | null> {
  return asPerson(sql, w.company, w.person, at(w), async (call) => {
    const [v] = await call.tx.unsafe<VersionRow[]>(`select * from ${S(call)}.ontology_versions order by version desc limit 1`);
    return v ? stored(v) : null;
  });
}

// The new current version, kept with the app versions it read, and its Audit entry.
export async function saveOntology(sql: postgres.Sql, w: Who, inputHash: string, written: OntologyWritten, read: OntologyRead[]): Promise<number> {
  return asPerson(sql, w.company, w.person, at(w), async (call) => {
    mustBeAdmin(call);
    // One save at a time: the next number is taken under a lock on the versions.
    await call.tx.unsafe(`lock table ${S(call)}.ontology_versions in exclusive mode`);
    const [last] = await call.tx.unsafe<{ version: number }[]>(`select coalesce(max(version), 0)::int as version from ${S(call)}.ontology_versions`);
    const version = last!.version + 1;
    await call.tx.unsafe(`insert into ${S(call)}.ontology_versions (version, input_hash, written, read, written_at, written_by) values ($1, $2, $3, $4, $5, $6)`, [
      version,
      inputHash,
      call.tx.json(written as never),
      call.tx.json(read as never),
      at(w).toISOString(),
      w.person,
    ]);
    await logEvent(call.tx, w.company, { at: at(w), who: w.person, event: "ontology.written", details: { version } });
    return version;
  });
}

// ── Versions (M34) ──

export type OntologyVersionItem = { version: number; writtenAt: Date; apps: number; what: string };

// What a version was written after, in fixed words, from what it read against the version before it:
// "Written after Customer contracts was added. 6 apps.", "Written after changes to Hiring and Spend."
export function versionWhat(version: number, read: OntologyRead[], before: OntologyRead[] | null, by: string | null): string {
  const n = plural(read.length, "app");
  const regenerated = by ? ` Regenerated by ${by}.` : "";
  if (version === 1) return `First written, from ${n}.`;
  if (!before) return `Written from ${n}.${regenerated}`;
  const was = new Map(before.map((r) => [r.id, r]));
  const now = new Set(read.map((r) => r.id));
  const added = read.filter((r) => !was.has(r.id)).map((r) => r.name);
  const removed = before.filter((r) => !now.has(r.id)).map((r) => r.name);
  const changed = read.filter((r) => was.has(r.id) && (was.get(r.id)!.version !== r.version || was.get(r.id)!.name !== r.name)).map((r) => r.name);
  const parts = [
    ...(added.length ? [`${listOf(added)} ${added.length === 1 ? "was" : "were"} added`] : []),
    ...(removed.length ? [`${listOf(removed)} ${removed.length === 1 ? "was" : "were"} removed`] : []),
    ...(changed.length ? [`changes to ${listOf(changed)}`] : []),
  ];
  if (!parts.length) return `Written again; no app had changed.${regenerated}`;
  const count = added.length || removed.length ? ` ${n}.` : "";
  return `Written after ${listOf(parts)}.${count}${regenerated}`;
}

// Every kept version, newest first (admins only).
export async function listOntologyVersions(sql: postgres.Sql, w: Who): Promise<OntologyVersionItem[]> {
  return asPerson(sql, w.company, w.person, at(w), async (call) => {
    mustBeAdmin(call);
    const found = await call.tx.unsafe<VersionRow[]>(`select * from ${S(call)}.ontology_versions order by version`);
    const firstName = (id: string | null) => (id ? (call.setup.people.get(id)?.name.split(" ")[0] ?? null) : null);
    return found
      .map((v, i) => {
        const before = i > 0 && found[i - 1]!.version === v.version - 1 ? found[i - 1]!.read : null;
        return { version: v.version, writtenAt: v.written_at, apps: v.read.length, what: versionWhat(v.version, v.read, before, firstName(v.written_by)) };
      })
      .reverse();
  });
}

// One kept version (admins only), or null when there is none by that number.
export async function readOntologyVersion(sql: postgres.Sql, w: Who, version: number): Promise<(StoredOntology & { read: OntologyRead[] }) | null> {
  return asPerson(sql, w.company, w.person, at(w), async (call) => {
    mustBeAdmin(call);
    if (!Number.isInteger(version) || version < 1) return null;
    const [v] = await call.tx.unsafe<VersionRow[]>(`select * from ${S(call)}.ontology_versions where version = $1`, [version]);
    return v ? { ...stored(v), read: v.read } : null;
  });
}

// The apps and connections as a past version read them, from the app files at those versions, so its page shows the
// apps it described (an app added later isn't there). Owners are who made each app.
export async function pastInput(sql: postgres.Sql, w: Who, read: OntologyRead[]): Promise<Pick<OntologyInput, "capabilities" | "connections">> {
  return asPerson(sql, w.company, w.person, at(w), async (call) => {
    mustBeAdmin(call);
    if (!read.length) return { capabilities: [], connections: [] };
    const ids = read.map((r) => r.id);
    const versions = await call.tx.unsafe<{ app: string; version: number; file: CapabilityFile }[]>(`select app, version, file from ${S(call)}.app_versions where app = any($1::text[])`, [ids]);
    const owners = await ownersOf(call, ids);
    const files = new Map<string, CapabilityFile>();
    for (const r of read) {
      const file = versions.find((v) => v.app === r.id && v.version === r.version)?.file;
      if (file) files.set(r.id, file);
    }
    const order = ids.filter((id) => files.has(id));
    const capabilities = order.map((id): OntologyCapability => {
      const file = files.get(id)!;
      return {
        id,
        name: file.name,
        icon: file.icon,
        version: read.find((r) => r.id === id)!.version,
        text: file.sheets.map((s) => `${s.name} sheet:`).join("\n"),
        sheets: file.sheets.length,
        steps: stepsOf(file),
        owner: owners.get(id) ?? null,
        rows: 0,
      };
    });
    return { capabilities, connections: connectionsOf(order, files) };
  });
}

// The banner over a past version (m34-c): "You're reading version 1, from Oct 14. It describes Hiring, … as they
// were then."
export function pastBanner(version: number, writtenAt: Date, names: string[], now: Date, timeZone: string, fmt: Formats = US): string {
  const when = writtenWhen(writtenAt, now, timeZone, fmt).split(", ").slice(0, -1).join(", ");
  const describes = names.length ? ` It describes ${listOf(names)} as ${names.length === 1 ? "it was" : "they were"} then.` : "";
  return `You're reading version ${version}, from ${when}.${describes}`;
}

// ── The page (4e) ──

export type OntologyView = {
  company: string;
  intro: string | null;
  paragraphs: string[];
  version: number | null;
  writtenAt: Date | null;
  capabilities: number;
  connections: { from: string; to: string; fromIcon: string; toIcon: string; fromColor?: string; toColor?: string; phrase: string }[];
  each: { name: string; icon: string; color?: string; sentence: string; meta: string }[];
  worth: string[];
};

// Worth a look: the coherence check's items first, then prompt 6's, at most five.
export function worthALook(coherence: CoherenceItem[], written: string[]): string[] {
  return [...coherence.map((c) => c.text), ...written].slice(0, 5);
}

// "Openings, candidates and interviews." from the sheet names, when prompt 6 hasn't written its sentence.
const sheetsSentence = (text: string) => {
  const sheets = text.split("\n").filter((l) => / sheet: /.test(l)).map((l) => l.split(" sheet:")[0]!);
  const list = sheets.map((s, i) => (i ? s.toLowerCase() : s));
  return `${listOf(list)}.`;
};

// colors: each app's icon colour by name, kept out of the input the Ontology prompt reads.
export function ontologyView(input: OntologyInput, stored: StoredOntology | null, coherence: CoherenceItem[] = [], colors: ReadonlyMap<string, string> = new Map()): OntologyView {
  const w = stored?.written;
  const icon = new Map(input.capabilities.map((c) => [c.name, c.icon]));
  return {
    company: input.company.name,
    intro: w?.intro ?? null,
    paragraphs: w?.paragraphs ?? [],
    version: stored?.version ?? null,
    writtenAt: stored?.writtenAt ?? null,
    capabilities: input.capabilities.length,
    connections: input.connections.map((c) => ({ from: c.from, to: c.to, fromIcon: icon.get(c.from) ?? "layout-grid", toIcon: icon.get(c.to) ?? "layout-grid", fromColor: colors.get(c.from), toColor: colors.get(c.to), phrase: w?.phrases[c.key] ?? c.reading })),
    each: input.capabilities.map((c) => ({
      name: c.name,
      icon: c.icon,
      color: colors.get(c.name),
      sentence: w?.sentences[c.name] ?? sheetsSentence(c.text),
      meta: [plural(c.sheets, "sheet"), c.steps, c.owner ? `owned by ${c.owner}` : ""].filter(Boolean).join(" · "),
    })),
    worth: worthALook(coherence, w?.worth ?? []),
  };
}

// Download (4e): the page as plain text.
export function ontologyText(v: OntologyView): string {
  const lines = [`How ${v.company} runs`, ""];
  if (v.intro) lines.push(v.intro, "");
  if (v.paragraphs.length) lines.push("How it all fits together", "", ...v.paragraphs.flatMap((p) => [p, ""]));
  if (v.connections.length) lines.push("Every connection", "", ...v.connections.map((c) => `${c.from} → ${c.to}: ${c.phrase}`), "");
  lines.push("Each app in a sentence", "", ...v.each.flatMap((c) => [`${c.name}: ${c.sentence}`, `  ${c.meta}`]), "");
  if (v.worth.length) lines.push("Worth a look", "", ...v.worth.map((x) => `- ${x}`), "");
  return `${lines.join("\n").trimEnd()}\n`;
}

// "Written by Bike from the setup of your 6 apps · version 3 · regenerated today, 9:00 am".
// A past version (m34-c) reads "· version 1 · Oct 14, 4:10 pm".
export function ontologyLine(v: Pick<OntologyView, "capabilities" | "version" | "writtenAt">, now: Date, timeZone: string, fmt: Formats = US, past = false): string {
  const head = `Written by Bike from the setup of your ${plural(v.capabilities, "app", "apps")}`;
  if (!v.version || !v.writtenAt) return head;
  return `${head} · version ${v.version} · ${past ? "" : "regenerated "}${writtenWhen(v.writtenAt, now, timeZone, fmt)}`;
}

// "today, 9:00 am", "Oct 14, 4:10 pm".
export function writtenWhen(at: Date, now: Date, timeZone: string, fmt: Formats = US): string {
  const day = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
  const date = day(at) === day(now) ? "today" : formatDay(day(at), fmt);
  const time = new Intl.DateTimeFormat("en-US", { timeZone, hour: "numeric", minute: "2-digit", hour12: true }).format(at).toLowerCase();
  return `${date}, ${time}`;
}
