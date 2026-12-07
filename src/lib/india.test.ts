import { describe, expect, it } from "vitest";
import { gstinCheckChar, gstinProblem, stateName, tanProblem } from "./india.ts";

// A GSTIN and a TAN, checked as the GST network and the Income Tax department write them (0.7, A2).
describe("a GSTIN", () => {
  it("takes its last character from the mod-36 check of the first 14", () => {
    // The GST network's own published example.
    expect(gstinCheckChar("27AAPFU0939F1Z")).toBe("V");
    expect(gstinProblem("27AAPFU0939F1ZV")).toBeNull();
    expect(gstinProblem(" 27aapfu0939f1zv ")).toBeNull();
  });

  it("says what's wrong in plain words", () => {
    expect(gstinProblem("27AAPFU0939F1ZW")).toMatch(/last character doesn't match/);
    expect(gstinProblem("27AAPFU0939F1V")).toMatch(/15 characters/);
    expect(gstinProblem("25AAPFU0939F1ZV")).toMatch(/25 isn't one/);
  });

  it("knows the states by their GST codes", () => {
    expect(stateName("29")).toBe("Karnataka");
    expect(stateName("26")).toBe("Dadra and Nagar Haveli and Daman and Diu");
    expect(stateName("25")).toBeNull();
  });
});

describe("a TAN", () => {
  it("is four letters, five digits and a letter", () => {
    expect(tanProblem("BLRA12345B")).toBeNull();
    expect(tanProblem("BLR123456B")).toMatch(/four letters/);
  });
});
