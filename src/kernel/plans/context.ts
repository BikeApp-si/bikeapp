// What a plan is built from (Bike 1's plans/context.ts), read with the asking admin's access: the apps they can see
// (structure only, by name), People, and the company. The same call gives the names the kernel checks the plan
// against, so the AI can't name an app the admin can't see.
import type { CapabilityFile } from "../../appfile/file.ts";
import type { Call } from "../call.ts";
import { q } from "../../tables/ddl.ts";
import { KernelError } from "../company.ts";
import { appsFor } from "../reads.ts";
import { companyFormats } from "../settings.ts";
import { describeAll } from "./structure.ts";

export async function planContext(call: Call) {
  const { tx, setup, ctx } = call;
  const S = q(setup.schema);
  const me = setup.people.get(ctx.person);
  if (!me?.admin) throw new KernelError("Only admins can do that.");
  const visible = await appsFor(call);
  const files = new Map<string, CapabilityFile>(visible.map((a) => [a.id, a.file]));
  const [co] = await tx.unsafe<{ name: string | null; time_zone: string }[]>(`select name, time_zone from ${S}.company`);
  const formats = await companyFormats(tx, ctx.company);
  const directory = await tx.unsafe<{ id: string; title: string | null; team: string | null }[]>(`select id, title, team from ${S}.people`);
  const extra = new Map(directory.map((p) => [p.id, p]));
  const people = [...setup.people].map(([id, p]) => ({ id, ...p }));
  const personName = (id: string) => setup.people.get(id)?.name;
  const managerEmail = (id: string | null) => (id ? setup.people.get(id)?.email : undefined) ?? null;
  return {
    files,
    // The company's rules, for the loop check.
    companyRules: setup.rules.filter((r) => r.source.kind === "company"),
    order: visible.map((a) => a.id),
    keys: new Map(visible.map((a) => [a.id, a.key])),
    peopleByEmail: new Map(people.map((p) => [p.email.toLowerCase(), p.id])),
    personName,
    formats,
    company: { name: co?.name ?? ctx.company, people: people.length, currency: formats.currency, timeZone: co?.time_zone ?? "UTC" },
    user: { name: me.name, email: me.email },
    existing: describeAll(visible.map((a) => a.id), files, personName),
    people: people
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((p) => ({ name: p.name, email: p.email, title: extra.get(p.id)?.title ?? null, team: extra.get(p.id)?.team ?? null, manager: managerEmail(p.manager) })),
  };
}
export type PlanContext = Awaited<ReturnType<typeof planContext>>;
