import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { connect } from "../db.ts";
import type { Company } from "../kernel/directory.ts";
import { importPeople } from "../kernel/people.ts";
import { outbox } from "../mail/send.ts";
import { schemaFor } from "../tables/apply.ts";
import { createHandoff, HANDOFF_TTL_MS, personForSession, redeemHandoff } from "./session.ts";
import { checkSignInCode, requestSignInCode } from "./signin.ts";
import { freshCompany, lastCode, meta, resetAuth } from "./test-helpers.ts";

// Bike 1's tests/tenancy.api.test.ts: kernel and sign-in calls made for Fernwood never reach Acme's people, codes or
// sessions. Each company is its own schema; the address picks it.

const sql = connect(process.env.FREEWHEEL_TEST_DATABASE_URL!);
afterAll(() => sql.end());

let fernwood: Company;
let acme: Company;
let samId: string;
let wadeId: string;

beforeAll(async () => {
  await resetAuth(sql, "ttenancy");
  const f = await freshCompany(sql, "ttenancy", "wade@fernwood.dev");
  const a = await freshCompany(sql, "ttenancy", "sam@acme.test");
  fernwood = f.co;
  acme = a.co;
  wadeId = f.personId;
  samId = a.personId;
});

async function signIn(co: Company, email: string) {
  await requestSignInCode(sql, co, email, meta("10.7.0.1"));
  const r = await checkSignInCode(sql, co, email, lastCode(email), meta("10.7.0.1"));
  if (!r.ok) throw new Error("sign in failed");
  return r.sessionToken;
}

describe("kernel reads", () => {
  it("can't find an Acme person by id from Fernwood", async () => {
    const found = await sql.unsafe(`select * from "${schemaFor(fernwood.address)}".people where id = $1`, [samId]);
    expect(found).toEqual([]);
  });

  it("can't link a Fernwood person to an Acme manager by email", async () => {
    const r = await sql.begin((tx) => importPeople(tx, fernwood.address, wadeId, [{ name: "Tess", email: `tess${Date.now()}@fernwood.dev`, managerEmail: "sam@acme.test" }], "test"));
    expect(r.flagged).toBe(1);
  });
});

describe("sign in", () => {
  it("Fernwood's address won't send a code to an Acme person", async () => {
    outbox().splice(0);
    await requestSignInCode(sql, fernwood, "sam@acme.test", meta("10.7.0.2"));
    expect(outbox()).toEqual([]);
  });

  it("an Acme code doesn't work on Fernwood's address", async () => {
    await requestSignInCode(sql, acme, "sam@acme.test", meta("10.7.0.3"));
    const r = await checkSignInCode(sql, fernwood, "sam@acme.test", lastCode("sam@acme.test"), meta("10.7.0.3"));
    expect(r.ok).toBe(false);
  });

  it("a Fernwood session isn't accepted by Acme", async () => {
    const token = await signIn(fernwood, "wade@fernwood.dev");
    expect((await personForSession(sql, fernwood.address, token))?.email).toBe("wade@fernwood.dev");
    expect(await personForSession(sql, acme.address, token)).toBeNull();
  });
});

describe("handoff tokens", () => {
  it("work once, on their own workspace, within 60 seconds", async () => {
    const make = () => createHandoff(sql, fernwood.address, wadeId);

    const wrongHost = await make();
    expect(await redeemHandoff(sql, acme.address, wrongHost)).toBeNull();

    const once = await make();
    expect(await redeemHandoff(sql, fernwood.address, once)).not.toBeNull();
    expect(await redeemHandoff(sql, fernwood.address, once)).toBeNull();

    const late = await make();
    expect(await redeemHandoff(sql, fernwood.address, late, new Date(Date.now() + HANDOFF_TTL_MS + 1000))).toBeNull();
  });
});
