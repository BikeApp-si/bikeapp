// The Company rules tab as the page shows it (Bike 1's server/chat/company-rules-view.ts, 0.2): the admin's chat, each
// preview in it and where it stands, and the company's rules on the right, as they are, or as a waiting preview would
// leave them (that rule marked).
import type postgres from "postgres";
import type { CompanyRule } from "../appfile/company.ts";
import type { CapabilityFile } from "../appfile/file.ts";
import { dateLines } from "../kernel/chat-list.ts";
import { plansIn, readChat, type Message, type Who } from "../kernel/chats.ts";
import { versionLine } from "../kernel/customize/text.ts";
import { companyFormats } from "../kernel/settings.ts";
import { schemaFor } from "../tables/apply.ts";
import { q } from "../tables/ddl.ts";
import { companyChatFor, placeOf, type CompanyDraft } from "./company-rules.ts";

// A reply still working after this long stopped before it finished.
export const STALE_MS = 10 * 60 * 1000;

export type CompanyDraftView = { id: string; state: "waiting" | "applying" | "applied" | "replaced"; draft: CompanyDraft };
export type PanelRule = { id: string; text: string; appliesTo: string; marked: boolean };

export type CompanyRulesView = {
  company: string;
  chatId: string | null;
  messages: (Message & { stale: boolean })[];
  dates: Record<string, string>;
  drafts: Record<string, CompanyDraftView>;
  working: boolean;
  applying: boolean;
  panel: { line: string; rules: PanelRule[] };
  chips: string[]; // empty once the chat has started
};

// Examples to start from, while the chat is empty.
const CHIPS = ["Anything over $10,000 needs Lena's approval", "Tell the owner when anything waits more than 5 days", "Every new hire gets a laptop request in Spend"];

// Admins only (companyChatFor checks).
export async function companyRulesView(sql: postgres.Sql, w: Who): Promise<CompanyRulesView> {
  const now = w.now ?? new Date();
  const s = q(schemaFor(w.company));
  const chatId = await companyChatFor(sql, w);
  const [co] = await sql.unsafe<{ name: string | null; time_zone: string }[]>(`select name, time_zone from ${s}.company`);
  const timeZone = co?.time_zone ?? "UTC";
  const formats = await companyFormats(sql, w.company);
  const messages = chatId ? (await readChat(sql, w, chatId)).messages.map((m) => ({ ...m, stale: m.status === "working" && now.getTime() - new Date(m.at).getTime() > STALE_MS })) : [];
  const last = messages.at(-1);
  const applyingNow = !!last && last.from === "bike" && last.status === "working" && last.parts.some((p) => p.kind === "status" && p.head === "Part");
  const drafts: Record<string, CompanyDraftView> = {};
  for (const p of chatId ? await plansIn(sql, w, chatId) : []) {
    if ((p.draft as { kind?: string }).kind !== "company") continue;
    drafts[p.id] = { id: p.id, state: p.status === "created" ? "applied" : p.status === "replaced" ? "replaced" : applyingNow ? "applying" : "waiting", draft: p.draft as CompanyDraft };
  }
  const open = Object.values(drafts).find((d) => d.state === "waiting" || d.state === "applying");

  const apps = await sql.unsafe<{ id: string; file: CapabilityFile }[]>(`select a.id, v.file from ${s}.apps a join ${s}.app_versions v on v.app = a.id and v.version = a.version where a.removed_at is null`);
  const files = new Map(apps.map((a) => [a.id, a.file] as const));
  const shown = (rules: CompanyRule[], marked: string | null): PanelRule[] =>
    rules.map((r) => ({ id: r.id, text: r.text, appliesTo: r.applications.map((a) => placeOf(files, a.capabilityId, a.trigger.sheet)).join(", "), marked: r.id === marked }));
  const [saved] = await sql.unsafe<{ version: number; rules: CompanyRule[]; at: Date; by: string | null }[]>(
    `select r.version, r.rules, r.created_at as at, p.name as by from ${s}.company_rules r left join ${s}.people p on p.id = r.created_by order by r.version desc limit 1`,
  );
  let line: string;
  let rules: PanelRule[];
  if (open) {
    rules = shown(open.draft.rules, open.draft.ruleId);
    line = open.state === "applying" ? "Updating · not live yet" : "Preview · not live yet";
  } else if (saved && saved.rules.length) {
    rules = shown(saved.rules, null);
    line = versionLine({ version: saved.version, at: new Date(saved.at), by: saved.by?.split(" ")[0] ?? null }, now, timeZone, "saved", formats);
  } else {
    rules = [];
    line = "No company rules yet";
  }
  return {
    company: co?.name ?? w.company,
    chatId,
    messages,
    dates: dateLines(messages, timeZone, now, formats),
    drafts,
    working: messages.some((m) => m.status === "working" && !m.stale),
    applying: applyingNow,
    panel: { line, rules },
    chips: messages.length ? [] : CHIPS,
  };
}
