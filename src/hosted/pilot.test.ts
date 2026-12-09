import { describe, expect, it } from "vitest";
import { maySignUp, trialCode, trialLabel } from "./pilot.ts";

// Only invited companies sign up during the pilot: the founders' emails in SIGNUP_ALLOWLIST.
describe("who may create a company", () => {
  it("takes the listed emails, in any case and spacing, and no others", () => {
    const env = { NODE_ENV: "production", SIGNUP_ALLOWLIST: " dana@orbit.test, Sam@Juniper.test " };
    expect(maySignUp("dana@orbit.test", env)).toBe(true);
    expect(maySignUp("SAM@juniper.test", env)).toBe(true);
    expect(maySignUp("mallory@evil.test", env)).toBe(false);
    expect(maySignUp("dana@orbit.test.evil.test", env)).toBe(false);
  });

  it("is closed in production without a list, open in development, and open to all with *", () => {
    expect(maySignUp("anyone@x.test", { NODE_ENV: "production" })).toBe(false);
    expect(maySignUp("anyone@x.test", { NODE_ENV: "production", SIGNUP_ALLOWLIST: "" })).toBe(false);
    expect(maySignUp("anyone@x.test", { NODE_ENV: "development" })).toBe(true);
    expect(maySignUp("anyone@x.test", { NODE_ENV: "production", SIGNUP_ALLOWLIST: "*" })).toBe(true);
  });
});

// Trial links (M10b): codes listed in SIGNUP_INVITES; one taken off the list no longer works.
describe("trial links", () => {
  const env = { SIGNUP_INVITES: " demo-q4w8z1, Investors-3hd8a2 " };
  it("takes a listed code in any case, and nothing else", () => {
    expect(trialCode("demo-q4w8z1", env)).toBe("demo-q4w8z1");
    expect(trialCode("INVESTORS-3HD8A2", env)).toBe("investors-3hd8a2");
    expect(trialCode("yc-wrong", env)).toBeNull();
    expect(trialCode("yc", env)).toBeNull();
    expect(trialCode("", env)).toBeNull();
    expect(trialCode("demo-q4w8z1", {})).toBeNull();
  });
  it("records a link by its label, the code without its random end", () => {
    expect(trialLabel("demo-q4w8z1")).toBe("demo");
    expect(trialLabel("seed-investors-3hd8a2")).toBe("seed-investors");
    expect(trialLabel("plain")).toBe("plain");
  });
});
