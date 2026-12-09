import { describe, expect, it } from "vitest";
import { APP_CREDITS, AUDIENCES, CREDITS, creditsFor, EDUCATION_SHOWN, plansFor, SEAT, SELF_HOSTED, SHOWN_AUDIENCES, TAX, TRIAL_DAYS } from "./pricing.ts";

// The plans as agreed (Nov 5): Business per person and Education per student, each in India and everywhere; a
// 30-day trial; AI credits to set up, then a free monthly refill; Enterprise with on-premise and your own AI model as
// options. The page shows what this file says.
describe("Bike's plans", () => {
  it("have a tab for businesses and one for educational institutions, the second hidden for now", () => {
    expect(AUDIENCES.map((a) => a.label)).toEqual(["Business", "Educational institutions"]);
    expect(EDUCATION_SHOWN).toBe(false);
    expect(SHOWN_AUDIENCES.map((a) => a.label)).toEqual(["Business"]);
  });

  it("are the plan by seat, with its free trial, and Enterprise, for each", () => {
    expect(plansFor("business").map((p) => p.name)).toEqual(["Business", "Enterprise"]);
    expect(plansFor("education").map((p) => p.name)).toEqual(["Education", "Enterprise"]);
  });

  it("price Business at ₹50 or $1 per person, and Education at ₹10 or $0.20 per student, a month", () => {
    expect(SEAT.business).toEqual({ unit: "person", price: { india: "₹50", everywhere: "$1" } });
    expect(SEAT.education).toEqual({ unit: "student", price: { india: "₹10", everywhere: "$0.20" } });
    const edu = plansFor("education")[0]!;
    expect(edu.per).toBe("per student a month");
    expect(edu.people).toBe("Any number of students");
    expect(edu.includes[0]).toBe("Teachers and staff included, at no extra cost");
    expect(plansFor("business")[0]!.includes).not.toContain("Teachers and staff included, at no extra cost");
    // 0.7: Accounts comes with the plan, said on the India tab only.
    expect(plansFor("business")[0]!.india).toEqual(["Accounts for Indian companies: GST and TDS (beta)"]);
    expect(plansFor("business")[1]!.india).toBeUndefined();
    // Freewheel's USA and Everywhere packs, said on the Everywhere tab.
    expect(plansFor("business")[0]!.everywhere).toEqual(["Accounts for the USA (sales tax) and everywhere else (a tax you set) (beta)"]);
    expect(plansFor("business")[0]!.people).toBe("Any number of people");
    expect(TAX).toEqual({ india: "taxes included", everywhere: "plus taxes" });
  });

  it("give Enterprise on-premise now (the open Bike is out, F20), and your own AI model as coming", () => {
    const enterprise = plansFor("business")[1]!;
    expect(enterprise.includes).toContain("On your own servers (on-premise), if you choose");
    expect(enterprise.coming).not.toContain("On your own servers (on-premise), if you choose");
    expect(enterprise.coming).toContain("Your own AI model, if you choose");
  });

  it("offer the open Bike, free on GitHub, and support for it, priced with each company (O5b; F20)", () => {
    expect(SELF_HOSTED.map((p) => [p.name, p.price("india"), p.price("everywhere")])).toEqual([
      ["Open source", "Free", "Free"],
      ["Support", "Talk to us", "Talk to us"],
    ]);
    expect(SELF_HOSTED[0]!.people).toBe("Apache-2.0, Bike 2.0.0");
    expect(SELF_HOSTED[0]!.cta).toEqual({ label: "Get it on GitHub", href: "https://github.com/BikeApp-si/bikeapp" });
    expect(SELF_HOSTED[0]!.more).toBeUndefined();
    expect(SELF_HOSTED[1]!.cta).toBeUndefined(); // Request access
    expect(SELF_HOSTED[1]!.includes).toContain("Email answers within one working day");
  });

  it("give Business a 30-day free trial with 1,000 credits, then 5,000 to set up and 2,500 every month", () => {
    expect(TRIAL_DAYS).toBe(30);
    expect(CREDITS).toMatchObject({ trial: 1000, onboarding: 5000, monthly: 2500 });
    expect(plansFor("education")[0]!.credits).toEqual(["1,000 AI credits in the 30-day free trial", "5,000 to set up when you subscribe", "2,500 free every month after"]);
  });

  it("sell AI as credits: Claude's price × 1.5, a credit worth $0.01", () => {
    expect(creditsFor(0.1)).toBe(15);
    expect(creditsFor(0.2)).toBe(30);
    expect(creditsFor(0.0001)).toBe(1);
    expect(APP_CREDITS).toBe("15–30");
  });
});
