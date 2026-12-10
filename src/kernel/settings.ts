// Settings (Bike 1's 9b and M26, from server/kernel/settings.ts): the company's logo and name, its website and
// address, how it writes money, numbers and dates, and who the admins are. Admins only, checked here. Not app rows,
// so each change is an event in the Audit log, in words.
// The Owner is the first person in People, who made the company: always an admin. The last admin can't be removed.
import type postgres from "postgres";
import { shortName } from "../lib/address.ts";
import { formatDate, formatNumber, formatsOf, type Formats } from "../lib/format.ts";
import { isCountry, isCurrency } from "../lib/places.ts";
import { isTimeZone, timeZoneLabel } from "../lib/timezones.ts";
import { schemaFor } from "../tables/apply.ts";
import { q } from "../tables/ddl.ts";
import { KernelError } from "./company.ts";
import { logEvent } from "./events.ts";

type Tx = postgres.TransactionSql;
type Db = postgres.Sql | Tx;

type CompanyRow = {
  name: string | null;
  website: string | null;
  street: string | null;
  city: string | null;
  address_region: string | null;
  country: string | null;
  currency: string | null;
  number_grouping: string | null;
  date_style: string | null;
  fiscal_year_start: number | null;
  time_zone: string | null;
};

export type Settings = {
  name: string;
  logo: boolean;
  website: string;
  street: string;
  city: string;
  addressRegion: string;
  country: string | null;
  currency: string;
  numberGrouping: "standard" | "indian";
  dateStyle: "mdy" | "dmy";
  fiscalYearStart: number;
  timeZone: string;
  admins: { id: string; name: string; owner: boolean }[];
};

export type SettingsChange = {
  name?: string;
  website?: string;
  street?: string;
  city?: string;
  addressRegion?: string;
  country?: string | null;
  currency?: string;
  numberGrouping?: "standard" | "indian";
  dateStyle?: "mdy" | "dmy";
  fiscalYearStart?: number;
  timeZone?: string;
};

// A web address as people write it, bare: "https://www.neem.in/" is "neem.in".
const DOMAIN = /^([a-z0-9-]+\.)+[a-z]{2,}(\/\S*)?$/i;
const bareWebsite = (w: string) => w.trim().replace(/^https?:\/\//i, "").replace(/^www\./i, "").replace(/\/$/, "");

const MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const SAMPLE = 1_234_567;
const SAMPLE_DAY = "2026-11-14";
const numbersText = (g: string | null) => formatNumber(SAMPLE, formatsOf({ numberGrouping: g }));
const datesText = (d: string | null) => formatDate(SAMPLE_DAY, formatsOf({ dateStyle: d }));
const text = (v: string, max: number, what: string) => {
  const t = v.trim();
  if (t.length > max) throw new KernelError(`The ${what} is longer than ${max} characters.`);
  return t || null;
};

const formatsOfRow = (c: CompanyRow) =>
  formatsOf({ currency: c.currency, numberGrouping: c.number_grouping, dateStyle: c.date_style, fiscalYearStart: c.fiscal_year_start, timeZone: c.time_zone });

export async function mustBeAdmin(tx: Db, s: string, person: string) {
  const [p] = await tx.unsafe<{ admin: boolean }[]>(`select admin from ${s}.people where id = $1`, [person]);
  if (!p?.admin) throw new KernelError("Only admins can do that.");
}

async function companyRow(tx: Db, s: string, lock = false): Promise<CompanyRow> {
  const [c] = await tx.unsafe<CompanyRow[]>(
    `select name, website, street, city, address_region, country, currency, number_grouping, date_style, fiscal_year_start, time_zone from ${s}.company${lock ? " for update" : ""}`,
  );
  if (!c) throw new KernelError("No workspace.");
  return c;
}

const ownerOf = async (tx: Db, s: string) => (await tx.unsafe<{ id: string }[]>(`select id from ${s}.people order by seq limit 1`))[0]?.id ?? null;

export async function getSettings(sql: postgres.Sql, company: string, by: string): Promise<Settings> {
  const s = q(schemaFor(company));
  return sql.begin(async (tx) => {
    await mustBeAdmin(tx, s, by);
    const c = await companyRow(tx, s);
    const [logo] = await tx.unsafe(`select 1 from ${s}.company_logo`);
    const owner = await ownerOf(tx, s);
    const admins = await tx.unsafe<{ id: string; name: string }[]>(`select id, name from ${s}.people where admin order by seq`);
    // The Owner first, then the others in People's order.
    const ordered = [...admins.filter((a) => a.id === owner), ...admins.filter((a) => a.id !== owner)];
    const f = formatsOfRow(c);
    return {
      name: c.name ?? company,
      logo: !!logo,
      website: c.website ?? "",
      street: c.street ?? "",
      city: c.city ?? "",
      addressRegion: c.address_region ?? "",
      country: c.country,
      currency: f.currency,
      numberGrouping: f.grouping,
      dateStyle: f.dates,
      fiscalYearStart: f.yearStart,
      timeZone: c.time_zone ?? "UTC",
      admins: ordered.map((a) => ({ id: a.id, name: a.name, owner: a.id === owner })),
    };
  });
}

export async function updateSettings(sql: postgres.Sql, company: string, by: string, change: SettingsChange, at = new Date()): Promise<{ changed: boolean }> {
  const s = q(schemaFor(company));
  return sql.begin(async (tx) => {
    await mustBeAdmin(tx, s, by);
    const c = await companyRow(tx, s, true);
    const set: Record<string, unknown> = {};
    const details: Record<string, unknown> = {};
    if (change.name !== undefined) {
      const name = change.name.trim();
      if (!name) throw new KernelError("The company needs a name.");
      if (name.length > 80) throw new KernelError("The name is longer than 80 characters.");
      if (name !== c.name) {
        set.name = name;
        set.short_name = shortName(name);
        details.name = { from: c.name, to: name };
      }
    }
    // Each field that changed, in words for the Audit log: "currency USD → INR".
    const put = <K extends keyof CompanyRow>(key: K, to: CompanyRow[K], label: string, shown: (v: unknown) => unknown = (v) => v ?? "") => {
      const from = shown(c[key]);
      if (from === shown(to)) return; // the same as read, e.g. an empty grouping and "standard"
      set[key] = to;
      details[label] = { from, to: shown(to) };
    };
    if (change.website !== undefined) {
      const site = change.website.trim() ? bareWebsite(change.website) : null;
      if (site && !DOMAIN.test(site)) throw new KernelError("The website isn't a web address, like fernwood.dev.");
      put("website", site, "website");
    }
    if (change.street !== undefined) put("street", text(change.street, 120, "street"), "street");
    if (change.city !== undefined) put("city", text(change.city, 80, "city"), "city");
    if (change.addressRegion !== undefined) put("address_region", text(change.addressRegion, 80, "state or region"), "state");
    if (change.country !== undefined) {
      if (change.country !== null && !isCountry(change.country)) throw new KernelError("Pick a country from the list.");
      put("country", change.country, "country");
    }
    if (change.currency !== undefined) {
      if (!isCurrency(change.currency)) throw new KernelError("Pick a currency from the list.");
      put("currency", change.currency, "currency", (v) => v ?? "USD");
    }
    if (change.numberGrouping !== undefined) {
      if (change.numberGrouping !== "standard" && change.numberGrouping !== "indian") throw new KernelError("Pick how numbers are written.");
      put("number_grouping", change.numberGrouping, "numbers", (v) => numbersText(v as string | null));
    }
    if (change.dateStyle !== undefined) {
      if (change.dateStyle !== "mdy" && change.dateStyle !== "dmy") throw new KernelError("Pick how dates are written.");
      put("date_style", change.dateStyle, "dates", (v) => datesText(v as string | null));
    }
    if (change.fiscalYearStart !== undefined) {
      const m = change.fiscalYearStart;
      if (!Number.isInteger(m) || m < 1 || m > 12) throw new KernelError("Pick the month the year starts in.");
      put("fiscal_year_start", m, "yearStarts", (v) => MONTH_NAMES[((v as number | null) ?? 1) - 1]);
    }
    // The company's time zone: its days, date rules, reminders and the morning email follow it.
    if (change.timeZone !== undefined) {
      if (!change.timeZone || !isTimeZone(change.timeZone)) throw new KernelError("Pick a time zone from the list.");
      put("time_zone", change.timeZone, "timeZone", (v) => timeZoneLabel((v as string | null) ?? "UTC"));
    }
    const keys = Object.keys(set);
    if (!keys.length) return { changed: false };
    await tx.unsafe(`update ${s}.company set ${keys.map((k, i) => `${q(k)} = $${i + 1}`).join(", ")}`, keys.map((k) => set[k]) as never[]);
    await logEvent(tx, company, { at, who: by, event: "settings.updated", details });
    return { changed: true };
  });
}

// What the bytes are, not what the name says: only a PNG or a JPG.
function imageKind(bytes: Uint8Array): string | null {
  const png = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (png.every((b, i) => bytes[i] === b)) return "image/png";
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  return null;
}

const MAX_LOGO_BYTES = 25 * 1024 * 1024;

// The logo, kept in the company's own tables; it replaces the one before.
export async function setLogo(sql: postgres.Sql, company: string, by: string, file: { name: string; bytes: Uint8Array }, at = new Date()): Promise<{ changed: true }> {
  const s = q(schemaFor(company));
  return sql.begin(async (tx) => {
    await mustBeAdmin(tx, s, by);
    if (!file.bytes.length) throw new KernelError("Upload the logo first.");
    const mime = imageKind(file.bytes);
    if (!mime) throw new KernelError("The logo must be a PNG or JPG.");
    if (file.bytes.length > MAX_LOGO_BYTES) throw new KernelError("That file is over 25 MB.");
    await tx.unsafe(
      `insert into ${s}.company_logo (name, mime, bytes, updated_at, updated_by) values ($1, $2, $3, $4, $5)
       on conflict (one) do update set name = excluded.name, mime = excluded.mime, bytes = excluded.bytes, updated_at = excluded.updated_at, updated_by = excluded.updated_by`,
      [file.name, mime, Buffer.from(file.bytes), at.toISOString(), by],
    );
    await logEvent(tx, company, { at, who: by, event: "settings.updated", details: { logo: file.name } });
    return { changed: true as const };
  });
}

// The logo for anyone, signed in or not: the sign-in pages, the browser-tab icon and emails show it. Null when none.
export async function companyLogo(sql: Db, company: string): Promise<{ mime: string; bytes: Uint8Array; updatedAt: Date } | null> {
  const [row] = await sql.unsafe<{ mime: string; bytes: Buffer; updated_at: Date }[]>(`select mime, bytes, updated_at from ${q(schemaFor(company))}.company_logo`);
  return row ? { mime: row.mime, bytes: new Uint8Array(row.bytes), updatedAt: row.updated_at } : null;
}

// How the company writes money, numbers and dates, from its Settings; empty fields take the default.
export async function companyFormats(sql: Db, company: string): Promise<Formats> {
  return formatsOfRow(await companyRow(sql, q(schemaFor(company))));
}

// The same, read once for a kernel call: its words (History, Waiting on me, refusals) write money and dates as the
// company does, not in dollars.
const formatsByCall = new WeakMap<object, Promise<Formats>>();
export function callFormats(call: { tx: Db; ctx: { company: string } }): Promise<Formats> {
  let f = formatsByCall.get(call);
  if (!f) formatsByCall.set(call, (f = companyFormats(call.tx, call.ctx.company)));
  return f;
}

async function personIn(tx: Tx, s: string, person: string) {
  const [p] = await tx.unsafe<{ id: string; email: string; admin: boolean }[]>(`select id, email, admin from ${s}.people where id = $1`, [person]);
  if (!p) throw new KernelError("That person isn't in People.");
  return p;
}

export async function addAdmin(sql: postgres.Sql, company: string, by: string, person: string, at = new Date()): Promise<{ changed: boolean }> {
  const s = q(schemaFor(company));
  return sql.begin(async (tx) => {
    await mustBeAdmin(tx, s, by);
    const p = await personIn(tx, s, person);
    if (p.admin) return { changed: false };
    await tx.unsafe(`update ${s}.people set admin = true where id = $1`, [p.id]);
    await logEvent(tx, company, { at, who: by, event: "admin.added", details: { person: p.email } });
    return { changed: true };
  });
}

export async function removeAdmin(sql: postgres.Sql, company: string, by: string, person: string, at = new Date()): Promise<{ changed: boolean }> {
  const s = q(schemaFor(company));
  return sql.begin(async (tx) => {
    await mustBeAdmin(tx, s, by);
    const p = await personIn(tx, s, person);
    if (!p.admin) return { changed: false };
    if ((await ownerOf(tx, s)) === p.id) throw new KernelError("The owner stays an admin.");
    const admins = await tx.unsafe(`select id from ${s}.people where admin for update`);
    if (admins.length <= 1) throw new KernelError("The workspace needs at least one admin.");
    await tx.unsafe(`update ${s}.people set admin = false where id = $1`, [p.id]);
    await logEvent(tx, company, { at, who: by, event: "admin.removed", details: { person: p.email } });
    return { changed: true };
  });
}

// Admins may say yes from their own AI (Settings › MCP): Create, Build all and Apply, said in Claude Code or claude.ai
// after the admin read Bike's preview there. Off until an admin turns it on; each turn is an Audit log event.
export async function approvesInChat(db: Db, company: string): Promise<boolean> {
  const [c] = await db.unsafe<{ approve_in_chat: boolean }[]>(`select approve_in_chat from ${q(schemaFor(company))}.company`);
  return !!c?.approve_in_chat;
}

export async function setApprovesInChat(sql: postgres.Sql, company: string, by: string, on: boolean, at = new Date()): Promise<void> {
  const s = q(schemaFor(company));
  await sql.begin(async (tx) => {
    await mustBeAdmin(tx, s, by);
    if ((await approvesInChat(tx, company)) === on) return;
    await tx.unsafe(`update ${s}.company set approve_in_chat = $1`, [on]);
    await logEvent(tx, company, { at, who: by, event: "settings.updated", details: { approveInChat: { from: on ? "off" : "on", to: on ? "on" : "off" } } });
  });
}
