// Writing the form through Customize (customize-form.spec.ts) on fernwood-17: Customer contracts as before its tabs
// (Bike 1's seedWithoutContractForm), so "Split the contract form into Basics, Dates and Documents" does what it says.
import type postgres from "postgres";
import type { CapabilityFile } from "../../src/appfile/file.ts";
import { installApp } from "../../src/kernel/company.ts";
import { schemaFor } from "../../src/tables/apply.ts";
import { q } from "../../src/tables/ddl.ts";
import { fernwood, type Seed } from "../seed.ts";

const withoutContractForm: Seed = async (sql: postgres.Sql, address) => {
  const { ids } = (await fernwood(sql, address)) as { ids: Map<string, string> };
  const S = q(schemaFor(address));
  const [app] = await sql.unsafe<{ id: string; key: string; file: CapabilityFile }[]>(
    `select a.id, a.key, v.file from ${S}.apps a join ${S}.app_versions v on v.app = a.id and v.version = a.version where v.file->>'name' = 'Customer contracts'`,
  );
  const file = structuredClone(app!.file);
  const contracts = file.sheets.find((x) => x.id === "contracts")!;
  if (!contracts.form) return;
  delete contracts.form;
  await installApp(sql, address, { key: app!.key, id: app!.id, file }, ids.get("wade")!);
};

export default { "fernwood-17": withoutContractForm } satisfies Record<string, Seed>;
