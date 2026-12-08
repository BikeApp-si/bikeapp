// A fresh company for the gallery's tests, as Bike 1's kernelWorkspace: Ada (admin) manages Priya and Rita; Priya
// manages Maya and Omar. With the kernel's calls the set tests make, each as a person on a day.
import { randomUUID } from "node:crypto";
import type postgres from "postgres";
import { setupCompany } from "../kernel/company.ts";
import { asPerson, listRows, type Row } from "../kernel/reads.ts";
import { waitingFor } from "../kernel/waiting.ts";
import { write, type Op } from "../kernel/write.ts";
import { schemaFor } from "../tables/apply.ts";
import { q } from "../tables/ddl.ts";

export type Name = "ada" | "priya" | "rita" | "maya" | "omar";
export type TestCompany = ReturnType<typeof kernelOf> & { company: string; id: Record<Name, string> };

export const at = (d: string) => new Date(`${d}T06:00:00Z`);

export async function testCompany(sql: postgres.Sql, company: string): Promise<TestCompany> {
  await sql.unsafe(`drop schema if exists ${q(schemaFor(company))} cascade`);
  const id: Record<Name, string> = { ada: randomUUID(), priya: randomUUID(), rita: randomUUID(), maya: randomUUID(), omar: randomUUID() };
  await setupCompany(sql, company, [
    { id: id.ada, name: "Ada Admin", email: "ada@k.example", admin: true },
    { id: id.priya, name: "Priya Nair", email: "priya@k.example", manager: id.ada },
    { id: id.rita, name: "Rita Gomez", email: "rita@k.example", manager: id.ada },
    { id: id.maya, name: "Maya Chen", email: "maya@k.example", manager: id.priya },
    { id: id.omar, name: "Omar Ali", email: "omar@k.example", manager: id.priya },
  ]);
  return { company, id, ...kernelOf(sql, company, id) };
}

function kernelOf(sql: postgres.Sql, company: string, id: Record<Name, string>) {
  const ctx = (who: Name, day: string) => ({ company, person: id[who], way: "screen" as const, today: day, now: at(day) });
  const run = (who: Name, day: string, op: Op) => write(sql, ctx(who, day), [op]);
  return {
    who: (n: Name = "ada", day?: string) => ({ company, person: id[n], ...(day ? { now: at(day) } : {}) }),
    add: async (who: Name, app: string, sheet: string, values: Record<string, unknown>, day: string) => ({ id: (await run(who, day, { kind: "add", app, sheet, values })).rows[0]! }),
    move: (who: Name, app: string, sheet: string, row: string, step: string, day: string) => run(who, day, { kind: "move", app, sheet, row, step }),
    decide: (who: Name, app: string, sheet: string, row: string, choice: "approve" | "decline", day: string) => run(who, day, { kind: "decide", app, sheet, row, choice }),
    change: (who: Name, app: string, sheet: string, row: string, values: Record<string, unknown>, day: string) => run(who, day, { kind: "change", app, sheet, row, values }),
    list: (who: Name, app: string, sheet: string, day: string): Promise<Row[]> => asPerson(sql, company, id[who], at(day), (call) => listRows(call, app, sheet)),
    get: async (who: Name, app: string, sheet: string, row: string, day: string): Promise<Row> =>
      (await asPerson(sql, company, id[who], at(day), (call) => listRows(call, app, sheet))).find((r) => r.id === row)!,
    waiting: (who: Name, day: string) => waitingFor(sql, company, id[who], { at: at(day) }),
  };
}
