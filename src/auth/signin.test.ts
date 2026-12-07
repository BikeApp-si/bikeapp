import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { connect } from "../db.ts";
import { eventsOf } from "../kernel/events.ts";
import { outbox } from "../mail/send.ts";
import { schemaFor } from "../tables/apply.ts";
import { endSession, personForSession, createSession } from "./session.ts";
import { checkSignInCode, codeLogLine, requestSignInCode } from "./signin.ts";
import { freshCompany, lastCode, meta, resetAuth } from "./test-helpers.ts";

// Sign-in by email code (F8), from Bike 1's server/auth/signin.test.ts and session.test.ts.
const sql = connect(process.env.FREEWHEEL_TEST_DATABASE_URL!);
afterAll(() => sql.end());
beforeAll(() => resetAuth(sql, "tsignin"));
beforeEach(() => void outbox().splice(0));

const T0 = new Date("2026-10-26T22:34:00Z");
const later = (ms: number) => new Date(T0.getTime() + ms);
const wrong = (code: string) => (code.startsWith("A") ? "B" : "A") + code.slice(1);
const fresh = (email?: string) => freshCompany(sql, "tsignin", email);
const addPerson = (address: string, name: string, email: string, admin = false) =>
  sql.unsafe(`insert into "${schemaFor(address)}".people (id, name, email, admin) values (gen_random_uuid(), $1, $2, $3)`, [name, email, admin]);

describe("sign in by email code", () => {
  it("emails a code as on 1e and signs in once with it", async () => {
    const { co, email } = await fresh();
    expect(await requestSignInCode(sql, co, email, meta(), T0)).toEqual({ ok: true });
    const mail = outbox().at(-1)!;
    expect(mail.subject).toMatch(/^Your Bike code: \w{3}-\w{3}$/);
    expect(mail.text).toContain(`Hi Ada, here is your code to sign in to ${co.name}:`);
    expect(mail.text).toContain("It expires in 10 minutes and works once. Sign-in from Chrome on macOS, at 5:34 pm.");
    expect(mail.text).toContain("Not you? You can ignore this email; nobody can sign in without the code.");

    const code = lastCode(email);
    const ok = await checkSignInCode(sql, co, email.toUpperCase(), code.toLowerCase(), meta(), later(60_000));
    expect(ok.ok).toBe(true);
    if (ok.ok) expect((await personForSession(sql, co.address, ok.sessionToken, later(60_000)))?.email).toBe(email);
    // One use.
    expect((await checkSignInCode(sql, co, email, code, meta(), later(70_000))).ok).toBe(false);
  });

  it("expires after 10 minutes", async () => {
    const { co, email } = await fresh();
    await requestSignInCode(sql, co, email, meta(), T0);
    const r = await checkSignInCode(sql, co, email, lastCode(email), meta(), later(10 * 60_000 + 1));
    expect(r).toEqual({ ok: false, triesLeft: null, newCodeSent: false });
  });

  it("counts tries down and sends a new code after the fifth wrong one", async () => {
    const { co, email } = await fresh();
    await requestSignInCode(sql, co, email, meta("10.0.1.1"), T0);
    const first = lastCode(email);
    const left = [];
    for (let i = 0; i < 4; i++) left.push((await checkSignInCode(sql, co, email, wrong(first), meta("10.0.1.1"), later(i * 1000))) as { triesLeft: number });
    expect(left.map((r) => r.triesLeft)).toEqual([4, 3, 2, 1]);
    expect(await checkSignInCode(sql, co, email, wrong(first), meta("10.0.1.1"), later(5000))).toEqual({ ok: false, triesLeft: 0, newCodeSent: true });
    // The old code no longer works; the new one does.
    expect((await checkSignInCode(sql, co, email, first, meta("10.0.1.1"), later(6000))).ok).toBe(false);
    expect((await checkSignInCode(sql, co, email, lastCode(email), meta("10.0.1.1"), later(7000))).ok).toBe(true);

    const events = (await eventsOf(sql, co.address)).map((e) => e.event);
    // Five on the first code, one when the old code was tried against the new one.
    expect(events.filter((e) => e === "auth.code_failed")).toHaveLength(6);
    expect(events.filter((e) => e === "auth.code_sent")).toHaveLength(2);
    expect(events.filter((e) => e === "auth.signin")).toHaveLength(1);
  });

  it("sends nothing to an email that isn't in People, and says the same", async () => {
    const { co } = await fresh();
    expect(await requestSignInCode(sql, co, "stranger@else.dev", meta(), T0)).toEqual({ ok: true });
    expect(outbox()).toHaveLength(0);
  });

  it("limits codes to 5 per email in 15 minutes", async () => {
    const { co, email } = await fresh();
    for (let i = 0; i < 5; i++) expect((await requestSignInCode(sql, co, email, meta(`10.1.0.${i}`), later(i * 60_000))).ok).toBe(true);
    expect(await requestSignInCode(sql, co, email, meta("10.1.0.9"), later(5 * 60_000))).toEqual({ ok: false, retryInMinutes: 10 });
    // The window slides: the first request falls out after 15 minutes.
    expect((await requestSignInCode(sql, co, email, meta("10.1.0.9"), later(15 * 60_000 + 1))).ok).toBe(true);
  });

  it("limits codes to 20 per IP in 15 minutes, across emails", async () => {
    const { co } = await fresh();
    const emails = Array.from({ length: 21 }, (_, i) => `p${i}@ip.dev`);
    for (const e of emails) await addPerson(co.address, e, e);
    for (let i = 0; i < 20; i++) expect((await requestSignInCode(sql, co, emails[i]!, meta("10.2.0.1"), T0)).ok).toBe(true);
    expect((await requestSignInCode(sql, co, emails[20]!, meta("10.2.0.1"), T0)).ok).toBe(false);
  });

  it("an expired session signs nobody in", async () => {
    const { co, email } = await fresh();
    await requestSignInCode(sql, co, email, meta("10.3.0.1"), T0);
    const r = await checkSignInCode(sql, co, email, lastCode(email), meta("10.3.0.1"), T0);
    if (!r.ok) throw new Error("sign in failed");
    expect(await personForSession(sql, co.address, r.sessionToken, later(31 * 24 * 3600_000))).toBeNull();
  });
});

describe("people lookups stay inside the company", () => {
  it("finds the person case-insensitively", async () => {
    const { co, address } = await fresh();
    await sql.unsafe(`update "${schemaFor(address)}".people set email = 'Mixed@Case.dev'`);
    await requestSignInCode(sql, co, "mixed@case.dev", meta("10.4.0.1"), T0);
    expect(outbox()).toHaveLength(1);
  });
});

// Before a mail relay: an admin's code goes to the log once; anyone else gets nothing, and the reply is the same.
describe("sign in without a mail relay", () => {
  it("writes an admin's code to the log, which signs them in", async () => {
    const { co, email } = await fresh();
    vi.stubEnv("EMAIL_PROVIDER", "none");
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    try {
      expect(await requestSignInCode(sql, co, email, meta("10.5.0.1"), T0)).toEqual({ ok: true });
      expect(outbox()).toHaveLength(0);
      expect(log).toHaveBeenCalledTimes(1);
      const line = String(log.mock.calls[0]![0]);
      const code = line.match(/: (\w{3}-\w{3}) /)![1]!;
      expect(line).toBe(codeLogLine(email, code.replace("-", "")));
      expect(line).toMatch(new RegExp(`^Sign-in code for ${email}: \\w{3}-\\w{3} \\(expires in 10 minutes\\)$`));
      expect((await checkSignInCode(sql, co, email, code, meta("10.5.0.1"), later(60_000))).ok).toBe(true);
    } finally {
      log.mockRestore();
      vi.unstubAllEnvs();
    }
  });

  it("logs nothing for someone who isn't an admin, and answers the same", async () => {
    const { co } = await fresh();
    await addPerson(co.address, "Maya Employee", "maya@here.dev");
    vi.stubEnv("EMAIL_PROVIDER", "none");
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    try {
      expect(await requestSignInCode(sql, co, "maya@here.dev", meta("10.5.0.2"), T0)).toEqual({ ok: true });
      expect(log).not.toHaveBeenCalled();
      expect(outbox()).toHaveLength(0);
    } finally {
      log.mockRestore();
      vi.unstubAllEnvs();
    }
  });
});

describe("endSession (Log out)", () => {
  it("ends this company's session only and records auth.signout", async () => {
    const a = await fresh();
    const b = await fresh();
    const tokenA = await createSession(sql, a.address, a.personId);
    const tokenB = await createSession(sql, b.address, b.personId);
    await endSession(sql, a.address, tokenA);
    expect(await personForSession(sql, a.address, tokenA)).toBeNull();
    expect(await personForSession(sql, b.address, tokenB)).not.toBeNull();
    // A token from another company ends nothing there, and signs nobody in.
    await endSession(sql, a.address, tokenB);
    expect(await personForSession(sql, b.address, tokenB)).not.toBeNull();
    expect(await personForSession(sql, a.address, tokenB)).toBeNull();
    const last = (await eventsOf(sql, a.address)).at(-1)!;
    expect(last).toMatchObject({ who: a.personId, event: "auth.signout" });
  });
});
