// A capability at every limit (0.5, M25), as Bike 1's seedBigCapability: Fernwood with Admissions (6 sheets of 40
// questions, 20 rules), and three applications with every question answered that a flow reads.
import { randomUUID } from "node:crypto";
import { installApp } from "../../src/kernel/company.ts";
import { write } from "../../src/kernel/write.ts";
import { bigFile } from "../../test/fixtures.ts";
import { fernwood, type Seed } from "../seed.ts";

const admissions: Seed = async (sql, address) => {
  const { ids } = (await fernwood(sql, address)) as { ids: Map<string, string> };
  const wade = ids.get("wade")!;
  const app = randomUUID();
  await installApp(sql, address, { key: "admissions", id: app, file: bigFile([wade]) }, wade);
  const now = new Date();
  for (const [n, student] of ["Aarav Shah", "Diya Menon", "Kabir Rao"].entries())
    await write(sql, { company: address, person: wade, way: "screen", today: now.toISOString().slice(0, 10), now }, [
      { kind: "add", app, sheet: "applications", values: { student, grade: `g${n + 1}`, fee: 1_500_000, q12: `Answer ${n}`, q36: `Last answer ${n}` } },
    ]);
};

export default { "fernwood-25": admissions } satisfies Record<string, Seed>;
