import { afterAll, describe, expect, it } from "vitest";
import { connect } from "../../db.ts";
import { schemaFor } from "../../tables/apply.ts";
import { setupCompany } from "../company.ts";
import { eventsOf } from "../events.ts";
import { addressLine, checkOrganization, fromAddress, fromAddressLine, saveOrganization, timeZoneName, type OrgReading } from "./organization.ts";

// Setup's organization (Bike 1's server/kernel/setup/organization.test.ts): the pure rules unchanged; saving over
// Freewheel's company row, its Audit entry an event.
const sql = connect(process.env.FREEWHEEL_TEST_DATABASE_URL!);
afterAll(() => sql.end());

const SAID = "Fernwood Labs, 210 Congress Ave, Austin TX. fernwood.dev. We build developer tools.";
const FERNWOOD: OrgReading = {
  name: "Fernwood Labs",
  address: { street: "210 Congress Ave", city: "Austin", region: "TX", country: "US" },
  what_it_does: "Builds developer tools for engineering teams",
  business_model: "Subscription, B2B",
  products: ["Fernwood CI", "Fernwood Trace"],
  website: "fernwood.dev",
  missing: [],
};
const TODAY = new Date("2026-10-28T12:00:00Z");
const ADA = "00000000-0000-4000-8000-0000000000d1";

describe("organization", () => {
  it("sets currency, fiscal year and time zone from the address, and keeps the country for holidays later", () => {
    const f = fromAddress("US", "America/Chicago");
    expect(f).toEqual({ currency: "USD", holidayCountry: "US", fiscalYearStart: 1, numberGrouping: "standard", dateStyle: "mdy", timeZone: "America/Chicago" });
    expect(fromAddressLine(f)).toBe("USD · Central time · Jan to Dec");
    expect(fromAddress("SI", "Europe/Ljubljana").currency).toBe("EUR");
    expect(fromAddressLine(fromAddress(null, "UTC"))).toBe("UTC · Jan to Dec");
    // India (M26): rupees, 12,34,567, "14 Nov 2026" and April to March.
    const india = fromAddress("IN", "Asia/Kolkata");
    expect(india).toMatchObject({ currency: "INR", fiscalYearStart: 4, numberGrouping: "indian", dateStyle: "dmy" });
    expect(fromAddressLine(india)).toMatch(/^INR · .+ · Apr to Mar$/);
    // The UK and Australia: their currency, day-first dates, and years from April and July.
    expect(fromAddress("GB", "Europe/London")).toMatchObject({ currency: "GBP", fiscalYearStart: 4, numberGrouping: "standard", dateStyle: "dmy" });
    expect(fromAddressLine(fromAddress("AU", "Australia/Sydney"))).toMatch(/^AUD · .+ · Jul to Jun$/);
  });

  it("names time zones as people say them", () => {
    expect(timeZoneName("America/Chicago")).toBe("Central time");
    expect(timeZoneName("Asia/Kolkata")).toBe("India time");
    expect(timeZoneName("Europe/London")).toBe("UK time");
  });

  it("writes the address as 2c shows it", () => {
    expect(addressLine(FERNWOOD.address)).toBe("210 Congress Ave, Austin, TX");
    expect(addressLine({ city: "Ljubljana", country: "SI" })).toBe("Ljubljana");
  });

  it("refuses a country that isn't a code and a website nobody wrote", () => {
    expect(checkOrganization(FERNWOOD, SAID)).toEqual([]);
    expect(checkOrganization({ ...FERNWOOD, address: { city: "Austin", country: "USA" } }, SAID)[0]).toMatch(/ISO 3166/);
    expect(checkOrganization({ ...FERNWOOD, website: "fernwoodlabs.com" }, SAID)[0]).toMatch(/isn't in what the admin wrote/);
    expect(checkOrganization({ ...FERNWOOD, website: "https://www.fernwood.dev/" }, SAID)).toEqual([]);
  });

  it("saves on Continue to your team, with one settings.updated entry", async () => {
    const company = "t-setup-org";
    const s = schemaFor(company);
    await sql.unsafe(`drop schema if exists ${s} cascade`);
    await setupCompany(sql, company, [{ id: ADA, name: "Ada", email: "ada@fernwood.dev", admin: true }], { timeZone: "America/Chicago" });
    await sql.begin((tx) => saveOrganization(tx, company, ADA, FERNWOOD, TODAY));
    const [c] = await sql.unsafe(`select name, short_name, city, address_region, country, website, currency, holiday_country, fiscal_year_start, products from ${s}.company`);
    expect(c).toMatchObject({ name: "Fernwood Labs", short_name: "Fernwood", city: "Austin", address_region: "TX", country: "US", website: "fernwood.dev", currency: "USD", holiday_country: "US", fiscal_year_start: 1, products: ["Fernwood CI", "Fernwood Trace"] });
    // Freewheel's test company is set up without a workspace.created event (directory.ts writes that one).
    expect((await eventsOf(sql, company)).map((e) => e.event)).toEqual(["settings.updated"]);
  });
});
