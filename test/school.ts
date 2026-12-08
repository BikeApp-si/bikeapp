// G3: Greenfield Public School, as Bike 1's seed/school.ts makes it: a CBSE school in Bengaluru that added the CBSE
// school set (gallery/cbse-school) on April 1, 2026, with its staff filling the set's slots by job title. A few rows for
// the flows: Class 6 and 7 with their sections and class teachers, the year's fee structures, students with their fee
// cards (made by the set's company rule), one payment, and an application that has been offered a seat. Rows live
// here, never in the set. A second run, on a company that exists, changes nothing.
import { randomUUID } from "node:crypto";
import path from "node:path";
import type postgres from "postgres";
import { addSet, suggestSlots } from "../src/gallery/add.ts";
import { loadSet } from "../src/gallery/format.ts";
import { setupCompany } from "../src/kernel/company.ts";
import { asPerson, listRows } from "../src/kernel/reads.ts";
import { write, type Op } from "../src/kernel/write.ts";
import { schemaFor } from "../src/tables/apply.ts";
import { q } from "../src/tables/ddl.ts";

const DOMAIN = "greenfield.test";
// user, name, title, team; Meera, the principal, is the admin and everyone's manager.
const PEOPLE: [string, string, string, string][] = [
  ["meera", "Meera Krishnan", "Principal", "Leadership"],
  ["rahul", "Rahul Verma", "Office administrator", "Office"],
  ["sunita", "Sunita Rao", "Accountant", "Office"],
  ["kavya", "Kavya Menon", "Teacher", "Teachers"],
  ["arjun", "Arjun Pillai", "Teacher", "Teachers"],
  ["farah", "Farah Khan", "Teacher", "Teachers"],
];

const at = (day: string, time = "10:00") => new Date(`${day}T${time}:00+05:30`);

export async function seedSchool(sql: postgres.Sql, company: string): Promise<{ created: boolean; ids: Map<string, string> }> {
  const S = q(schemaFor(company));
  const [there] = await sql.unsafe(`select 1 from information_schema.schemata where schema_name = $1`, [schemaFor(company)]);
  if (there) {
    const ids = new Map((await sql.unsafe<{ id: string; email: string }[]>(`select id, email from ${S}.people`)).map((p) => [p.email.split("@")[0]!, p.id]));
    return { created: false, ids };
  }
  const ids = new Map(PEOPLE.map(([user]) => [user, randomUUID()]));
  const id = (user: string) => ids.get(user)!;
  await setupCompany(
    sql,
    company,
    PEOPLE.map(([user, name]) => ({ id: id(user), name, email: `${user}@${DOMAIN}`, admin: user === "meera", ...(user === "meera" ? {} : { manager: id("meera") }) })),
    { timeZone: "Asia/Kolkata" },
  );
  for (const [user, , title, team] of PEOPLE) await sql.unsafe(`update ${S}.people set title = $2, team = $3 where id = $1`, [id(user), title, team]);
  // M26: rupees, 12,34,567, "14 Nov 2026", a year from April.
  await sql.unsafe(
    `update ${S}.company set name = 'Greenfield Public School', country = 'IN', city = 'Bengaluru', address_region = 'KA', currency = 'INR', holiday_country = 'IN', number_grouping = 'indian', date_style = 'dmy', fiscal_year_start = 4`,
  );

  const set = loadSet(path.join(import.meta.dirname, "..", "gallery/cbse-school"));
  const staff = PEOPLE.map(([user, , title]) => ({ id: id(user), title }));
  const added = await addSet(sql, { company, person: id("meera"), now: at("2026-04-01", "09:00") }, set, { apps: set.apps, slots: suggestSlots(set, staff) });
  const app = Object.fromEntries(added.apps.map((a) => [a.key, a.id]));
  const run = async (user: string, when: Date, op: Op) =>
    (await write(sql, { company, person: id(user), way: "screen", today: when.toISOString().slice(0, 10), now: when }, [op])).rows[0]!;

  // The office sets up the classes and sections.
  const office = at("2026-04-01", "09:30");
  const add = (values: Record<string, unknown>) => run("rahul", office, { kind: "add", app: app.students!, sheet: "classes", values });
  const class6 = await add({ name: "Class 6" });
  const class7 = await add({ name: "Class 7" });
  const a6 = await add({ name: "6 A", parent: class6, class_teacher: id("kavya"), room: "201" });
  const b6 = await add({ name: "6 B", parent: class6, class_teacher: id("arjun"), room: "202" });
  await add({ name: "7 A", parent: class7, class_teacher: id("farah"), room: "301" });

  // The accountant enters the year's fees: four instalments, due on the 10th of April, July, October and January.
  const dues = { due_1: "2026-04-10", due_2: "2026-07-10", due_3: "2026-10-10", due_4: "2027-01-10" };
  const accountant = at("2026-04-01", "11:00");
  await run("sunita", accountant, { kind: "add", app: app.fees!, sheet: "structures", values: { class: class6, from: "2026-04-01", tuition: 4_800_000, annual: 600_000, development: 0, activities: 0, ...dues } });
  await run("sunita", accountant, { kind: "add", app: app.fees!, sheet: "structures", values: { class: class7, from: "2026-04-01", tuition: 5_100_000, annual: 600_000, development: 0, activities: 300_000, ...dues } });

  // Students in 6 A and 6 B; each gets a fee card from the set's company rule.
  const STUDENTS: [name: string, section: string, admission: string, roll: number, phone: string][] = [
    ["Riya Iyer", a6, "GPS/2024/0112", 1, "+91 98450 11111"],
    ["Ishaan Gupta", a6, "GPS/2024/0118", 2, "+91 98450 22222"],
    ["Kabir Rao", b6, "GPS/2024/0131", 1, "+91 98450 33333"],
  ];
  for (const [name, section, admission_no, roll_no, phone] of STUDENTS)
    await run("rahul", at("2026-04-02"), { kind: "add", app: app.students!, sheet: "students", values: { name, class: class6, section, admission_no, roll_no, dob: "2014-07-15", phone } });

  // Riya's family paid the first instalment.
  const cards = await asPerson(sql, company, id("sunita"), at("2026-04-08"), (call) => listRows(call, app.fees!, "cards"));
  const riya = (await asPerson(sql, company, id("rahul"), office, (call) => listRows(call, app.students!, "students"))).find((s) => s.data.name === "Riya Iyer")!;
  const card = cards.find((c) => c.data.student === riya.id)!;
  await run("sunita", at("2026-04-08"), { kind: "add", app: app.fees!, sheet: "payments", values: { receipt_no: "R-2026-0001", card: card.id, amount: 1_350_000, mode: "upi", reference: "UPI 412233" } });

  // An application for Class 6, offered a seat.
  const application = await run("rahul", at("2026-10-12"), {
    kind: "add",
    app: app.admissions!,
    sheet: "applications",
    values: { child: "Aarav Sharma", class: class6, dob: "2014-05-11", gender: "boy", father: "Rohit Sharma", mother: "Neha Sharma", phone: "+91 98450 12345", last_school: "Little Flower School, Mysuru" },
  });
  await run("rahul", at("2026-10-14"), { kind: "move", app: app.admissions!, sheet: "applications", row: application, step: "interaction" });
  await run("rahul", at("2026-10-20"), { kind: "move", app: app.admissions!, sheet: "applications", row: application, step: "offered" });
  return { created: true, ids };
}
