import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { connect } from "../db.ts";
import { schemaFor } from "../tables/apply.ts";
import { setupCompany } from "./company.ts";
import { companyAt } from "./directory.ts";
import { eventsOf } from "./events.ts";
import { addAdmin, companyFormats, companyLogo, getSettings, removeAdmin, setLogo, updateSettings } from "./settings.ts";

// Settings (Bike 1's 9b and M26, from server/kernel/settings.test.ts): the company's name, logo, website, address,
// how it writes money, numbers and dates, and who the admins are. Admins only, checked in the kernel.
const sql = connect(process.env.FREEWHEEL_TEST_DATABASE_URL!);
afterAll(() => sql.end());

const COMPANY = "t-settings";
const ADA = "00000000-0000-4000-8000-0000000000c1";
const RITA = "00000000-0000-4000-8000-0000000000c2";
const MAYA = "00000000-0000-4000-8000-0000000000c3";
const AT = new Date(Date.UTC(2026, 10, 14, 9));

beforeAll(async () => {
  await sql.unsafe(`drop schema if exists ${schemaFor(COMPANY)} cascade`);
  await setupCompany(sql, COMPANY, [
    { id: ADA, name: "Ada Admin", email: "ada@s.example", admin: true },
    { id: RITA, name: "Rita Gomez", email: "rita@s.example" },
    { id: MAYA, name: "Maya Chen", email: "maya@s.example" },
  ]);
});

const lastEvent = async (event: string) => (await eventsOf(sql, COMPANY, { event: [event] })).at(-1);
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0]);

describe("settings", () => {
  it("shows the owner first and changes the name, with an Audit entry", async () => {
    const s = await getSettings(sql, COMPANY, ADA);
    expect(s.admins).toEqual([{ id: ADA, name: "Ada Admin", owner: true }]);
    await updateSettings(sql, COMPANY, ADA, { name: "  Fernwood Labs " }, AT);
    expect((await getSettings(sql, COMPANY, ADA)).name).toBe("Fernwood Labs");
    expect(await companyAt(sql, COMPANY)).toMatchObject({ name: "Fernwood Labs", shortName: "Fernwood" });
    expect((await lastEvent("settings.updated"))?.details).toMatchObject({ name: { to: "Fernwood Labs" } });
    await expect(updateSettings(sql, COMPANY, ADA, { name: " " })).rejects.toThrow(/needs a name/);
  });

  it("takes an uploaded image as the logo, never a PDF", async () => {
    await setLogo(sql, COMPANY, ADA, { name: "logo.png", bytes: PNG }, AT);
    expect((await getSettings(sql, COMPANY, ADA)).logo).toBe(true);
    expect(await companyLogo(sql, COMPANY)).toMatchObject({ mime: "image/png", bytes: PNG });
    expect((await lastEvent("settings.updated"))?.details).toEqual({ logo: "logo.png" });
    await expect(setLogo(sql, COMPANY, ADA, { name: "logo.pdf", bytes: new TextEncoder().encode("%PDF-1.7") })).rejects.toThrow(/PNG or JPG/);
    // Named as an image, but a PDF inside: the bytes decide.
    await expect(setLogo(sql, COMPANY, ADA, { name: "logo.png", bytes: new TextEncoder().encode("%PDF-1.7") })).rejects.toThrow(/PNG or JPG/);
    await expect(setLogo(sql, COMPANY, ADA, { name: "logo.png", bytes: new Uint8Array() })).rejects.toThrow(/Upload the logo first/);
    expect((await companyLogo(sql, COMPANY))?.mime).toBe("image/png");
  });

  it("adds and removes admins; the owner and the last admin stay", async () => {
    await addAdmin(sql, COMPANY, ADA, RITA, AT);
    expect((await lastEvent("admin.added"))?.details).toEqual({ person: "rita@s.example" });
    expect((await getSettings(sql, COMPANY, ADA)).admins.map((a) => a.id)).toEqual([ADA, RITA]);
    await expect(removeAdmin(sql, COMPANY, RITA, ADA)).rejects.toThrow(/owner stays an admin/);
    await removeAdmin(sql, COMPANY, RITA, RITA, AT);
    expect((await lastEvent("admin.removed"))?.details).toEqual({ person: "rita@s.example" });
    expect((await getSettings(sql, COMPANY, ADA)).admins.map((a) => a.id)).toEqual([ADA]);
  });

  it("keeps the website, address, currency, numbers, dates and year (M26), in words in the Audit log", async () => {
    const before = await getSettings(sql, COMPANY, ADA);
    expect(before).toMatchObject({ website: "", currency: "USD", numberGrouping: "standard", dateStyle: "mdy", fiscalYearStart: 1 });
    // Choosing what an empty field already reads as changes nothing.
    expect(await updateSettings(sql, COMPANY, ADA, { numberGrouping: "standard", dateStyle: "mdy", currency: "USD", fiscalYearStart: 1 })).toEqual({ changed: false });
    await updateSettings(sql, COMPANY, ADA, { website: "https://www.neem.in/", street: "12 MG Road", city: "Bengaluru", addressRegion: "KA", country: "IN", currency: "INR", numberGrouping: "indian", dateStyle: "dmy", fiscalYearStart: 4 }, AT);
    expect(await getSettings(sql, COMPANY, ADA)).toMatchObject({
      website: "neem.in", street: "12 MG Road", city: "Bengaluru", addressRegion: "KA", country: "IN",
      currency: "INR", numberGrouping: "indian", dateStyle: "dmy", fiscalYearStart: 4,
    });
    expect(await companyFormats(sql, COMPANY)).toMatchObject({ currency: "INR", grouping: "indian", dates: "dmy", yearStart: 4 });
    expect((await lastEvent("settings.updated"))?.details).toMatchObject({
      currency: { from: "USD", to: "INR" },
      numbers: { from: "1,234,567", to: "12,34,567" },
      dates: { from: "Nov 14, 2026", to: "14 Nov 2026" },
      yearStarts: { from: "January", to: "April" },
      website: { from: "", to: "neem.in" },
    });
    await expect(updateSettings(sql, COMPANY, ADA, { currency: "JPY" })).rejects.toThrow(/currency from the list/);
    await expect(updateSettings(sql, COMPANY, ADA, { country: "XX" })).rejects.toThrow(/country from the list/);
    await expect(updateSettings(sql, COMPANY, ADA, { website: "not a site" })).rejects.toThrow(/web address/);
    await expect(updateSettings(sql, COMPANY, ADA, { fiscalYearStart: 13 })).rejects.toThrow(/month the year starts/);
  });

  it("keeps the company's time zone, which its dates, reminders and emails follow (Fernwood, Dec 9)", async () => {
    expect((await getSettings(sql, COMPANY, ADA)).timeZone).toBe("UTC");
    expect(await updateSettings(sql, COMPANY, ADA, { timeZone: "UTC" })).toEqual({ changed: false });
    await updateSettings(sql, COMPANY, ADA, { timeZone: "Asia/Kolkata" }, AT);
    expect((await getSettings(sql, COMPANY, ADA)).timeZone).toBe("Asia/Kolkata");
    expect((await lastEvent("settings.updated"))?.details).toEqual({ timeZone: { from: "UTC", to: "India Standard Time · Bengaluru" } });
    await expect(updateSettings(sql, COMPANY, ADA, { timeZone: "Mars/Olympus" })).rejects.toThrow(/time zone from the list/);
    await expect(updateSettings(sql, COMPANY, MAYA, { timeZone: "UTC" })).rejects.toThrow(/Only admins/);
  });

  it("refuses everyone who isn't an admin, in the kernel", async () => {
    await expect(getSettings(sql, COMPANY, MAYA)).rejects.toThrow(/Only admins/);
    await expect(addAdmin(sql, COMPANY, MAYA, MAYA)).rejects.toThrow(/Only admins/);
    await expect(updateSettings(sql, COMPANY, MAYA, { name: "Mine" })).rejects.toThrow(/Only admins/);
    await expect(updateSettings(sql, COMPANY, MAYA, { currency: "EUR" })).rejects.toThrow(/Only admins/);
    await expect(setLogo(sql, COMPANY, MAYA, { name: "logo.png", bytes: PNG })).rejects.toThrow(/Only admins/);
  });
});
