import { describe, expect, it } from "vitest";
import { parseHost } from "./host.ts";

describe("parseHost", () => {
  const root = "localhost:3000";
  it("knows the root and www", () => {
    expect(parseHost("localhost:3000", root)).toEqual({ kind: "root" });
    expect(parseHost("www.localhost:3000", root)).toEqual({ kind: "root" });
  });
  it("reads the subdomain, case-insensitively", () => {
    expect(parseHost("Fernwood.localhost:3000", root)).toEqual({ kind: "workspace", subdomain: "fernwood" });
  });
  it("treats nested, foreign and empty hosts as unknown", () => {
    expect(parseHost("a.b.localhost:3000", root)).toEqual({ kind: "unknown" });
    expect(parseHost("fernwood.evil.com", root)).toEqual({ kind: "unknown" });
    expect(parseHost("localhost:3001", root)).toEqual({ kind: "unknown" });
    expect(parseHost(null, root)).toEqual({ kind: "unknown" });
  });
  it("works for the production domain", () => {
    expect(parseHost("fernwood.bikeapp.si", "bikeapp.si")).toEqual({ kind: "workspace", subdomain: "fernwood" });
  });
});
