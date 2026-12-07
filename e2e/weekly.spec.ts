import { expect, test } from "@playwright/test";
import { queueWeeklyEmails } from "../src/kernel/weekly.ts";
import { db, mailSeen, mailTo, type Mail } from "./helpers.ts";

// M34 · What changed this week, on fernwood-34 (a Fernwood copy; e2e/seeds/weekly.ts). The hourly job's run on
// Mon Oct 26 at 07:30 emails Wade and Lena, the two admins, last week (Oct 19–25) as the kernel counts it from the
// change sets; Maya gets nothing. A second run sends nothing more.
// Freewheel: Bike 1 ran tests/e2e/send-weekly.ts (queue, then send the outbox). Here the flow queues the weekly
// emails as the hourly tick does, for the given time, and the service's own worker sends the outbox (every minute).
test.describe.configure({ mode: "serial" });

const SUB = "fernwood-34";
const send = async (at: string) => {
  const sql = db();
  try {
    await queueWeeklyEmails(sql, SUB, new Date(at));
  } finally {
    await sql.end();
  }
};
const weekly = (subject: string) => subject.startsWith("What changed at Fernwood Labs") || subject.startsWith("A quiet week at Fernwood Labs");
// The clock isn't pinned (catalogue [~]: flows run on the real today), so on a real Monday the service's own hourly
// tick also emails the admins the week just gone: each check reads the email for the week it asked about.
const of = (range: string) => (subject: string) => weekly(subject) && subject.endsWith(`, ${range}`);
// The outbox goes once a minute.
const SENT = 75_000;

test("on Monday at 07:30 each admin gets last week in fixed words; nobody else does (m34-a)", async () => {
  test.setTimeout(150_000);
  const seen = { wade: await mailSeen("wade@fernwood.dev"), lena: await mailSeen("lena@fernwood.dev"), maya: await mailSeen("maya@fernwood.dev") };
  await send("2026-10-26T12:30:00Z");
  await send("2026-10-26T13:30:00Z"); // again: nothing more
  let mail: Mail | undefined;
  await expect.poll(async () => (mail = (await mailTo("wade@fernwood.dev")).find((m) => !seen.wade.has(m.id) && of("Oct 19–25")(m.subject)))?.subject, { timeout: SENT }).toBe(
    "What changed at Fernwood Labs, Oct 19–25",
  );
  expect(mail!.to).toBe("wade@fernwood.dev");
  for (const line of [
    "Good morning Wade, here is what changed in Bike last week, Monday Oct 19 to Sunday Oct 25.",
    "Hiring  1 candidate and 6 interviews added · 2 moved on, 1 to Hired",
    "Onboarding  1 plan and 6 tasks added · 8 moved on, 4 to Done",
    "Time off  1 request added",
    "Customer contracts  12 contracts, 4 renewals and 18 contacts added, 33 of them from imports",
    "Rules ran 11 times: 7 in Customer contracts, 3 in Hiring and 1 in Time off.",
    "Waiting longest",
    "You get this every Monday as an admin of Fernwood Labs.",
  ])
    expect(mail!.text).toContain(line);

  await expect.poll(async () => (await mailTo("lena@fernwood.dev")).filter((m) => !seen.lena.has(m.id) && of("Oct 19–25")(m.subject)).length, { timeout: SENT }).toBe(1);
  expect((await mailTo("wade@fernwood.dev")).filter((m) => !seen.wade.has(m.id) && of("Oct 19–25")(m.subject))).toHaveLength(1);
  expect((await mailTo("maya@fernwood.dev")).filter((m) => !seen.maya.has(m.id) && weekly(m.subject))).toHaveLength(0);
});

test("a week with nothing in it sends the short email (m34-a2)", async () => {
  test.setTimeout(150_000);
  const seen = await mailSeen("wade@fernwood.dev");
  await send("2026-08-24T12:30:00Z"); // Mon Aug 24: Aug 17–23, after Fernwood was set up and before its first rows
  let mail: Mail | undefined;
  await expect.poll(async () => (mail = (await mailTo("wade@fernwood.dev")).find((m) => !seen.has(m.id) && of("Aug 17–23")(m.subject)))?.subject, { timeout: SENT }).toBe(
    "A quiet week at Fernwood Labs, Aug 17–23",
  );
  expect(mail!.text).toContain("nothing changed in Bike last week, Monday Aug 17 to Sunday Aug 23: no rows were added or moved and no rules ran.");
});
