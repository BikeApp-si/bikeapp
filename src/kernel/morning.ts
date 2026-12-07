import type postgres from "postgres";
import { dayIn } from "../lib/format.ts";
import { schemaFor } from "../tables/apply.ts";
import { q } from "../tables/ddl.ts";
import { SYSTEM_ID } from "./call.ts";
import { itemsFor, readCall, type WaitingItem } from "./waiting.ts";

// The morning email, from Bike 1's morning.ts (8i): from 07:00 in the company's time zone, each person with something
// waiting on them gets one email listing it, from the same read as their Waiting on me. Nothing on a day with
// nothing. Written to the outbox in one transaction, at most once a person a day (morning_emails), and sent after it
// commits. How it reads as an email comes with F13.

export type MorningItem = Pick<WaitingItem, "app" | "appName" | "sheetId" | "rowId" | "title" | "rowName" | "step" | "label" | "due">;

export async function queueMorningEmails(sql: postgres.Sql, company: string, at: Date): Promise<{ queued: number }> {
  const s = q(schemaFor(company));
  return sql.begin(async (tx) => {
    const [settings] = await tx.unsafe<{ time_zone: string }[]>(`select time_zone from ${s}.company`);
    const today = dayIn(at, settings?.time_zone ?? "UTC");
    const people = await tx.unsafe<{ id: string }[]>(`select id from ${s}.people order by seq`);
    // One read of the company's setup; each person's list is then their own Waiting on me.
    const call = await readCall(tx, company, SYSTEM_ID, today);
    let queued = 0;
    for (const p of people) {
      const items: MorningItem[] = (await itemsFor(call, p.id)).map(({ app, appName, sheetId, rowId, title, rowName, step, label, due }) => ({ app, appName, sheetId, rowId, title, rowName, step, label, due }));
      if (!items.length) continue;
      const fresh = await tx.unsafe(`insert into ${s}.morning_emails (person, on_date, items, queued_at) values ($1, $2, $3, $4) on conflict do nothing returning 1`, [p.id, today, items.length, at.toISOString()]);
      if (!fresh.length) continue;
      await tx.unsafe(`insert into ${s}.outbox (person, kind, payload, created_at) values ($1, 'morning', $2, $3)`, [p.id, tx.json({ date: today, items } as never), at.toISOString()]);
      queued++;
    }
    return { queued };
  });
}
