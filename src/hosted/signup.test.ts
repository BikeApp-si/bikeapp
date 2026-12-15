import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { connect } from "../db.ts";
import { companyAt } from "../kernel/directory.ts";
import { eventsOf } from "../kernel/events.ts";
import { outbox } from "../mail/send.ts";
import { schemaFor } from "../tables/apply.ts";
import { NOT_INVITED, TRIAL_ENDED } from "./pilot.ts";
import { personForSession, redeemHandoff } from "../auth/session.ts";
import { botLike, checkCompanyName, checkName, checkSignupCode, checkSignupInput, finishSignup, signupForToken, startSignup } from "./signup.ts";
import { freshCompany, lastCode, meta, resetAuth } from "../auth/test-helpers.ts";

// Sign-up on the root address (F8), from Bike 1's hosted/auth/signup.test.ts.
const sql = connect(process.env.FREEWHEEL_TEST_DATABASE_URL!);
afterAll(() => sql.end());
beforeAll(() => resetAuth(sql, "tsignup"));
let n = 0;
const addr = (what: string) => `tsignup${what}${n++}`;

describe("sign up on the root host", () => {
  it("1b → code → 2a creates the company with its admin and hands off to the new address", async () => {
    const email = "founder@newco.dev";
    const started = await startSignup(sql, { name: "Nia Founder", email, company: "Newco Labs", timeZone: "Europe/Ljubljana" }, meta("10.9.0.1"));
    if (!started.ok) throw new Error("limited");
    expect(outbox().at(-1)!.text).toContain("Hi, here is your code to sign in to Bike:"); // nothing the visitor typed (sign-up form spam, below)

    // Not verified yet: no address can be picked.
    await expect(finishSignup(sql, started.token, { address: addr("x"), timeZone: "Europe/Ljubljana" })).rejects.toThrow();

    expect(await checkSignupCode(sql, started.token, lastCode(email), meta("10.9.0.1"), "UTC")).toEqual({ ok: true });
    const sub = addr("newco");
    const url = await finishSignup(sql, started.token, { address: sub, timeZone: "Europe/Ljubljana" });
    expect(url).toMatch(new RegExp(`^http://${sub}\\.localhost:3200/handoff\\?t=`));

    const co = (await companyAt(sql, sub))!;
    expect(co).toMatchObject({ name: "Newco Labs", shortName: "Newco", timeZone: "Europe/Ljubljana" });
    const token = new URL(url).searchParams.get("t")!;
    const session = await redeemHandoff(sql, sub, token);
    expect((await personForSession(sql, sub, session!))?.admin).toBe(true);
    // The hand-off works once.
    expect(await redeemHandoff(sql, sub, token)).toBeNull();

    const people = await sql.unsafe<{ name: string; email: string; admin: boolean }[]>(`select name, email, admin from "${schemaFor(sub)}".people`);
    expect(people.map((p) => [p.name, p.email, p.admin])).toEqual([["Nia Founder", email, true]]);
    expect((await eventsOf(sql, sub)).map((e) => e.event)).toEqual(["workspace.created"]);

    // The sign up is done; it can't make a second company.
    expect((await signupForToken(sql, started.token))?.completedAt).not.toBeNull();
    await expect(finishSignup(sql, started.token, { address: addr("second"), timeZone: "UTC" })).rejects.toThrow();
  });

  it("refuses an address that is taken, even after the live check", async () => {
    const email = "dup@newco.dev";
    const started = await startSignup(sql, { name: "Dup", email, company: "Dup", timeZone: "UTC" }, meta("10.9.0.2"));
    if (!started.ok) throw new Error("limited");
    await checkSignupCode(sql, started.token, lastCode(email), meta("10.9.0.2"), "UTC");
    const taken = await freshCompany(sql, "tsignup");
    await expect(finishSignup(sql, started.token, { address: taken.address, timeZone: "UTC" })).rejects.toThrow("That address is taken.");
    // The sign-up still waits for an address.
    await finishSignup(sql, started.token, { address: addr("dup"), timeZone: "UTC" });
  });

  it("with a list, only listed emails start, and one taken off the list can't finish", async () => {
    const email = "listed@newco.dev";
    const before = process.env.SIGNUP_ALLOWLIST;
    try {
      process.env.SIGNUP_ALLOWLIST = email;
      await expect(startSignup(sql, { name: "Mallory", email: "mallory@evil.test", company: "Evil", timeZone: "UTC" }, meta("10.9.0.3"))).rejects.toThrow("Bike isn’t open to this email yet");
      expect(checkSignupInput({ name: "Mallory", email: "mallory@evil.test", company: "Evil", timeZone: "UTC" })).toMatch(/^Bike isn’t open to this email yet/);
      const started = await startSignup(sql, { name: "Lis Ted", email, company: "Listed", timeZone: "UTC" }, meta("10.9.0.3"));
      if (!started.ok) throw new Error("limited");
      await checkSignupCode(sql, started.token, lastCode(email), meta("10.9.0.3"), "UTC");
      process.env.SIGNUP_ALLOWLIST = "someone-else@newco.dev";
      await expect(finishSignup(sql, started.token, { address: addr("listed"), timeZone: "UTC" })).rejects.toThrow("Bike isn’t open to this email yet");
    } finally {
      if (before === undefined) delete process.env.SIGNUP_ALLOWLIST;
      else process.env.SIGNUP_ALLOWLIST = before;
    }
  });
});

// Trial links: with a listed link anyone may create a company, which records the link and is held to 3 a day per
// network; a link taken off the list, or none, is refused.
describe("sign up through a trial link", () => {
  const env = { ...process.env };
  afterEach(() => void (process.env = { ...env }));
  let m = 0;
  const through = async (invite: string | null, ip: string) => {
    const email = `tara${m++}@gmail.com`;
    const started = await startSignup(sql, { name: "Tara Trial", email, company: "Trial Co", timeZone: "UTC", invite }, meta(ip));
    if (!started.ok) throw new Error("limited");
    await checkSignupCode(sql, started.token, lastCode(email), meta(ip), "UTC");
    return started.token;
  };

  it("lets any email in with a listed link, and records the link on the company and in the Audit log", async () => {
    Object.assign(process.env, { SIGNUP_ALLOWLIST: "founder@listed.dev", SIGNUP_INVITES: "demo-q4w8z1" });
    expect(checkSignupInput({ name: "Tara", email: "tara@gmail.com", company: "Trial Co", timeZone: "UTC", invite: "DEMO-Q4W8Z1" })).toBeNull();
    const sub = addr("trial");
    await finishSignup(sql, await through("demo-q4w8z1", "10.9.1.1"), { address: sub, timeZone: "UTC" }, meta("10.9.1.1"));
    expect((await companyAt(sql, sub))!.trial).toBe("demo");
    const [created] = await eventsOf(sql, sub);
    expect(created!.details).toMatchObject({ trialLink: "demo" });
  });

  it("refuses without a link, and a link taken off the list, also between the code and the address", async () => {
    Object.assign(process.env, { SIGNUP_ALLOWLIST: "founder@listed.dev", SIGNUP_INVITES: "demo-q4w8z1" });
    const input = { name: "Tara", email: "tara@gmail.com", company: "Trial Co", timeZone: "UTC" };
    expect(checkSignupInput(input)).toBe(NOT_INVITED);
    expect(checkSignupInput({ ...input, invite: "yc-old123" })).toBe(TRIAL_ENDED);
    const token = await through("demo-q4w8z1", "10.9.1.2");
    process.env.SIGNUP_INVITES = "yc-new456";
    await expect(finishSignup(sql, token, { address: addr("late"), timeZone: "UTC" }, meta("10.9.1.2"))).rejects.toThrow(TRIAL_ENDED);
  });

  it("allows 3 companies a day from one network through trial links, then says so", async () => {
    Object.assign(process.env, { SIGNUP_ALLOWLIST: "founder@listed.dev", SIGNUP_INVITES: "demo-q4w8z1" });
    const ip = "10.9.2.1";
    for (let i = 0; i < 3; i++) await finishSignup(sql, await through("demo-q4w8z1", ip), { address: addr("day"), timeZone: "UTC" }, meta(ip));
    const fourth = await through("demo-q4w8z1", ip);
    await expect(finishSignup(sql, fourth, { address: addr("day"), timeZone: "UTC" }, meta(ip))).rejects.toThrow("Too many new companies from this network today");
  });
});

// Sign-up form spam (owlrnd, Dec 9): an ad in the name, a stranger's address in the email. The name and company name
// refuse links and symbols, the code email to the unconfirmed address names neither, and a bot check guards the form.
describe("sign-up form spam", () => {
  it("refuses a name with a link, a web address, an @, emoji or symbols, or a long one; keeps real names", () => {
    for (const bad of ["🚀100k TL bonusunu almak icin simdi giris yap! https://t.ly/AsSs6 🚀", "Win at t.ly/AsSs6", "Visit www.win.tr", "spam.example.com", "me@x.dev", "Nia 🚀", "Nia <b>", "x".repeat(61)])
      expect(checkName(bad), bad).not.toBeNull();
    for (const good of ["Nia Founder", "Seán O’Brien-Kelly", "J. R. Smith", "Zoë Müller", "Đặng Thị Hà", "李小龙", "Anne-Marie d'Arc"]) expect(checkName(good), good).toBeNull();
  });

  it("a company name may be a web address but holds no link or symbols", () => {
    for (const good of ["Booking.com", "Smith & Sons", "Acme, Inc.", "Fernwood Labs (EU)"]) expect(checkCompanyName(good), good).toBeNull();
    for (const bad of ["Bonus https://t.ly/x", "Free at t.ly/x", "win.tr/bonus", "Acme 🚀", "x".repeat(81)]) expect(checkCompanyName(bad), bad).not.toBeNull();
    expect(checkSignupInput({ name: "Nia", email: "nia@newco.dev", company: "Win at t.ly/AsSs6", timeZone: "UTC" })).toBe("Please enter just your company name, without links or symbols.");
  });

  it("the code email to a new sign-up carries neither the name nor the company name", async () => {
    outbox().splice(0);
    const email = "spamcheck@newco.dev";
    await startSignup(sql, { name: "Nia Founder", email, company: "Spamcheck Labs", timeZone: "UTC" }, meta("10.9.0.40"));
    const sent = outbox().find((m) => m.to === email)!;
    expect(sent.text).toMatch(/^Hi, here is your code to sign in to Bike:/);
    expect(sent.text + sent.html).not.toContain("Nia");
    expect(sent.text + sent.html).not.toContain("Spamcheck Labs");
  });

  it("the bot check: the hidden field empty, the form drawn at least 3 seconds and at most a day ago", () => {
    const now = new Date("2026-12-15T10:00:00Z");
    const ago = (s: number) => String(now.getTime() - s * 1000);
    expect(botLike({ trap: "", started: ago(5) }, now, {})).toBe(false);
    expect(botLike({ trap: "", started: ago(1) }, now, {})).toBe(true);
    expect(botLike({ trap: "", started: ago(25 * 3600) }, now, {})).toBe(true);
    expect(botLike({ trap: "", started: "" }, now, {})).toBe(true);
    expect(botLike({ trap: "", started: "soon" }, now, {})).toBe(true);
    expect(botLike({ trap: "x", started: ago(5) }, now, {})).toBe(true);
    expect(botLike({ trap: "", started: ago(0) }, now, { SIGNUP_MIN_SECONDS: "0" })).toBe(false);
  });
});
