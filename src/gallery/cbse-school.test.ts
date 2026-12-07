import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { connect } from "../db.ts";
import { companyRules } from "../kernel/company-rules.ts";
import { runDateRules } from "../kernel/dates.ts";
import { asPerson } from "../kernel/reads.ts";
import { appOf, sheetOf } from "../kernel/setup.ts";
import { choicesFor, namesFor } from "../web/pages/sheet.ts";
import { addSet, previewSet } from "./add.ts";
import { checkSet } from "./check.ts";
import { loadSet } from "./format.ts";
import { at, testCompany, type TestCompany } from "./test-company.ts";

// G3 · Bike 1's server/kernel/gallery/cbse-school.test.ts: the CBSE school set (gallery/cbse-school), added to a test
// company and run through its main days in the kernel: an admission becomes a student with a fee card, fees are
// charged, paid and conceded through the ledger, an unexplained absence waits on the class teacher, a report card
// gets its grades, and class teachers see only their own section. Priya is the principal, Rita the office, Omar the
// accountant, Maya a teacher; Maya is class teacher of 6 A and Omar of 6 B.

const sql = connect(process.env.FREEWHEEL_TEST_DATABASE_URL!);
afterAll(() => sql.end());
const set = () => loadSet(path.join(import.meta.dirname, "..", "..", "gallery/cbse-school"));
const APPS = ["students", "admissions", "fees", "attendance", "exams", "staff_leave"];
type K = TestCompany;
const slots = (k: K) => ({ principal: [k.id.priya], office: [k.id.rita], accountant: [k.id.omar], teachers: [k.id.maya] });

describe("the CBSE school set", () => {
  it("passes the set's check", () => {
    const r = checkSet(set());
    expect(r.ok ? [] : r.problems).toEqual([]);
  });

  it("can't add Fees without Classes and students", async () => {
    const k = await testCompany(sql, "t-cbse-1");
    const p = await previewSet(sql, k.who(), set(), { apps: ["fees"], slots: slots(k) });
    expect(p.problems).toContain("Fees needs Classes and students, so add them together.");
  });

  it("names its four slots and adds its company rule", async () => {
    const k = await testCompany(sql, "t-cbse-2");
    const p = await previewSet(sql, k.who(), set(), { apps: APPS, slots: slots(k) });
    expect(p.problems).toEqual([]);
    expect(p.slots.map((s) => s.name)).toEqual(["Principal", "Office", "Accountant", "Teachers"]);
    expect(p.alsoChanges).toContain("Ontology › Company rules: adds “Every new student gets a fee card for the year.”");
  });
});

describe("a school's days", () => {
  let k: K;
  let app: Record<string, string>;
  const ids: Record<string, string> = {};

  beforeAll(async () => {
    k = await testCompany(sql, "t-cbse-days");
    const added = await addSet(sql, k.who("ada", "2026-04-01"), set(), { apps: APPS, slots: slots(k) });
    app = Object.fromEntries(added.apps.map((a) => [a.key, a.id]));
    const add = (sheet: string, values: Record<string, unknown>) => k.add("rita", app.students!, sheet, values, "2026-04-01");
    ids.class6 = (await add("classes", { name: "Class 6" })).id;
    ids.class7 = (await add("classes", { name: "Class 7" })).id;
    ids.a6 = (await add("classes", { name: "6 A", parent: ids.class6, class_teacher: k.id.maya })).id;
    ids.b6 = (await add("classes", { name: "6 B", parent: ids.class6, class_teacher: k.id.omar })).id;
    // ₹54,000 a year for Class 6 from April 2026, in four instalments.
    await k.add("omar", app.fees!, "structures", { class: ids.class6, from: "2026-04-01", tuition: 4_800_000, annual: 600_000, due_1: "2026-04-10", due_2: "2026-07-10", due_3: "2026-10-10", due_4: "2027-01-10" }, "2026-04-01");
  }, 60_000);

  const student = (name: string, section: string) => k.add("rita", app.students!, "students", { name, class: ids.class6, section, dob: "2014-06-02", phone: "+91 98450 00000" }, "2026-04-02");
  const cardOf = async (studentId: string, when = "2026-04-02") => (await k.list("omar", app.fees!, "cards", when)).find((r) => r.data.student === studentId)!;
  const labels = async (who: "priya" | "maya", day: string) => (await k.waiting(who, day)).map((w) => w.label);

  it("an admitted child becomes a student, without a section yet, with a fee card charged for the year", async () => {
    const appl = await k.add("rita", app.admissions!, "applications", { child: "Aarav Sharma", class: ids.class6, dob: "2014-05-11", phone: "+91 98450 12345", father: "Rohit Sharma" }, "2026-04-02");
    for (const step of ["interaction", "offered", "admitted"]) await k.move("rita", app.admissions!, "applications", appl.id, step, "2026-04-02");

    const aarav = (await k.list("rita", app.students!, "students", "2026-04-02")).find((s) => s.data.name === "Aarav Sharma")!;
    expect(aarav.data).toMatchObject({ class: ids.class6, father: "Rohit Sharma", dob: "2014-05-11" });
    expect(aarav.data.section ?? undefined).toBeUndefined();

    const card = await cardOf(aarav.id);
    expect(card.data).toMatchObject({ class: ids.class6, year_fee: 5_400_000, owing: 5_400_000 });
    ids.aarav = aarav.id;
  });

  it("a section from another class is refused", async () => {
    const other = await k.add("rita", app.students!, "classes", { name: "7 A", parent: ids.class7 }, "2026-04-02");
    await expect(student("Wrong Section", other.id)).rejects.toThrow(/The section is in the class/);
  });

  it("a payment and an approved concession lower what's owing; the fee due by now follows the instalments", async () => {
    const card = await cardOf(ids.aarav!);
    await k.add("omar", app.fees!, "payments", { receipt_no: "R-0001", card: card.id, amount: 1_350_000, mode: "upi" }, "2026-04-08");
    // More than what's owing is refused.
    await expect(k.add("omar", app.fees!, "payments", { receipt_no: "R-0002", card: card.id, amount: 9_000_000, mode: "cash" }, "2026-04-08")).rejects.toThrow(/owing/);

    const asked = await k.add("omar", app.fees!, "concessions", { card: card.id, amount: 270_000, reason: "sibling" }, "2026-04-08");
    expect((await cardOf(ids.aarav!, "2026-04-08")).data.owing).toBe(4_050_000);
    expect(await labels("priya", "2026-04-08")).toContain("Approve or decline");
    await k.move("priya", app.fees!, "concessions", asked.id, "approved", "2026-04-09");

    const after = await cardOf(ids.aarav!, "2026-07-11");
    expect(after.data.owing).toBe(3_780_000);
    // Two instalments of ₹13,500 are due by Jul 11; ₹13,500 paid and ₹2,700 conceded leave ₹10,800 overdue.
    expect(after.data.due_now).toBe(2_700_000);
    expect(after.data.overdue).toBe(1_080_000);
    expect(after.data.last_due).toBe("2026-07-10");
  });

  it("a week after an instalment is due, the accountant hears about overdue fees", async () => {
    const tick = (day: string) => runDateRules(sql, k.company, at(day), { app: app.fees! });
    expect(await tick("2026-07-16")).toEqual({ ran: 0 });
    const overdue = (await k.list("omar", app.fees!, "cards", "2026-07-17")).filter((r) => (r.data.overdue as number) > 0);
    expect(overdue.length).toBeGreaterThan(0);
    expect(await tick("2026-07-17")).toEqual({ ran: overdue.length });
    expect(await tick("2026-07-18")).toEqual({ ran: 0 });
  });

  it("an absence with no known reason waits on the class teacher until the parents are called", async () => {
    const riya = await student("Riya Iyer", ids.a6!);
    const absent = await k.add("maya", app.attendance!, "absences", { student: riya.id, section: ids.a6 }, "2026-04-03");
    expect((await k.waiting("maya", "2026-04-03")).map((w) => [w.title, w.label])).toContainEqual(["Riya Iyer", "Call the parents"]);
    await k.change("maya", app.attendance!, "absences", absent.id, { parents_called_on: "2026-04-03" }, "2026-04-03");
    expect(await labels("maya", "2026-04-03")).not.toContain("Call the parents");
    // A sick day waits on nobody.
    await k.add("maya", app.attendance!, "absences", { student: riya.id, section: ids.a6, date: "2026-04-06", reason: "sick" }, "2026-04-06");
    expect(await labels("maya", "2026-04-06")).not.toContain("Call the parents");
    ids.riya = riya.id;
  });

  it("class teachers see only their own section's students and absences", async () => {
    const kabir = await student("Kabir Rao", ids.b6!);
    await k.add("omar", app.attendance!, "absences", { student: kabir.id, section: ids.b6, reason: "family" }, "2026-04-03");
    const names = async (who: "maya" | "omar") => (await k.list(who, app.students!, "students", "2026-04-03")).map((r) => r.data.name);
    expect(await names("maya")).toContain("Riya Iyer");
    expect(await names("maya")).toContain("Kabir Rao"); // Maya is also a teacher, who sees every student
    const omarAbsences = await k.list("omar", app.attendance!, "absences", "2026-04-03");
    expect(omarAbsences.map((r) => r.data.student)).toEqual([kabir.id]);
    // Maya can't mark an absence in 6 B.
    await expect(k.add("maya", app.attendance!, "absences", { student: kabir.id, section: ids.b6 }, "2026-04-03")).rejects.toThrow();
  });

  it("a report card's subjects get totals and CBSE grades; the principal issues it", async () => {
    const saved = await k.add("maya", app.exams!, "report_cards", { student: ids.riya, section: ids.a6, year: "2026–27", term: "term_1" }, "2026-09-30");
    const MARKS: [string, number, number][] = [["english", 18, 74], ["mathematics", 15, 52], ["science", 9, 22], ["hindi", 8, 20]];
    for (const [subject, internal, exam] of MARKS) await k.add("maya", app.exams!, "marks", { report_card: saved.id, subject, internal, exam }, "2026-09-30");
    const lines = await k.list("maya", app.exams!, "marks", "2026-09-30");
    expect(lines.map((l) => [l.data.total, l.data.grade])).toEqual([[92, "A1"], [67, "B2"], [31, "E"], [28, "E"]]);
    const card = await k.get("maya", app.exams!, "report_cards", saved.id, "2026-09-30");
    expect(card.data).toMatchObject({ marks: 218, out_of: 400, section: ids.a6 });

    // A report card is titled by its student: pickers and linked fields read the student's name, never an id.
    const marksTitles = (who: "maya" | "omar") =>
      asPerson(sql, k.company, k.id[who], at("2026-09-30"), async (call) => {
        const exams = appOf(call.setup, app.exams!);
        const marks = sheetOf(exams, "marks");
        const options = await choicesFor(call, exams, marks.columns.find((c) => c.id === "report_card")!);
        const named = await namesFor(call, exams, marks);
        await named.load(lines);
        return { options, title: named.names.row(saved.id) };
      });
    const maya = await marksTitles("maya");
    expect(maya.options).toEqual([{ id: saved.id, name: "Riya Iyer" }]);
    expect(maya.title).toBe("Riya Iyer");
    // Omar can't see Riya's report card, so he isn't told its title.
    expect((await marksTitles("omar")).title || undefined).toBeUndefined();

    await k.move("maya", app.exams!, "report_cards", saved.id, "checked", "2026-09-30");
    // The class teacher can't issue it; the principal does.
    await expect(k.move("maya", app.exams!, "report_cards", saved.id, "issued", "2026-09-30")).rejects.toThrow();
    expect(await labels("priya", "2026-09-30")).toContain("Check and issue");
    await k.move("priya", app.exams!, "report_cards", saved.id, "issued", "2026-10-01");
    // Omar, class teacher of 6 B, doesn't see 6 A's report card or its marks, and can't add marks to it.
    expect(await k.list("omar", app.exams!, "report_cards", "2026-10-01")).toEqual([]);
    expect(await k.list("omar", app.exams!, "marks", "2026-10-01")).toEqual([]);
    await expect(k.add("omar", app.exams!, "marks", { report_card: saved.id, subject: "art", internal: 20, exam: 80 }, "2026-10-01")).rejects.toThrow();
  });

  it("an issued transfer certificate fills the student's Left on", async () => {
    const tc = await k.add("rita", app.students!, "tcs", { student: ids.aarav, leaving_on: "2027-03-31", reason: "moving" }, "2027-03-20");
    // The office can't issue it; it waits on the principal, who does.
    await expect(k.move("rita", app.students!, "tcs", tc.id, "issued", "2027-03-20")).rejects.toThrow();
    expect(await labels("priya", "2027-03-20")).toContain("Issue or cancel");
    await k.move("priya", app.students!, "tcs", tc.id, "issued", "2027-03-21");
    const aarav = await k.get("rita", app.students!, "students", ids.aarav!, "2027-03-21");
    expect(aarav.data.left_on).toBe("2027-03-31");
  });

  it("staff leave waits on the principal; a substitute is told; each teacher sees only their own leave", async () => {
    const leave = await k.add("maya", app.staff_leave!, "leave", { type: "casual", from: "2026-08-03", to: "2026-08-04" }, "2026-07-28");
    expect((await k.get("maya", app.staff_leave!, "leave", leave.id, "2026-07-28")).data.days).toBe(2);
    await expect(k.move("maya", app.staff_leave!, "leave", leave.id, "approved", "2026-07-28")).rejects.toThrow();
    expect((await k.waiting("priya", "2026-07-28")).map((w) => [w.title, w.label])).toContainEqual(["Maya Chen", "Approve or decline"]);
    await k.move("priya", app.staff_leave!, "leave", leave.id, "approved", "2026-07-29");
    await k.add("rita", app.staff_leave!, "substitutions", { section: ids.a6, date: "2026-08-03", period: "p2", absent: k.id.maya, substitute: k.id.omar, leave: leave.id }, "2026-07-29");
    expect(await k.list("omar", app.staff_leave!, "leave", "2026-07-29")).toEqual([]);
    expect((await k.list("omar", app.staff_leave!, "substitutions", "2026-07-29")).map((r) => r.data.period)).toEqual(["p2"]);
  });

  it("the set's company rule is the company's", async () => {
    const rules = await companyRules(sql, k.company, k.id.ada);
    expect(rules.rules.map((r) => r.text)).toEqual(["Every new student gets a fee card for the year."]);
  });
});
