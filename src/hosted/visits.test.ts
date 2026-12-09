import { asApp } from "../../test/app-role.ts";
import { afterAll, describe, expect, it } from "vitest";
import { connect } from "../db.ts";
import { withOwner } from "../tenancy.ts";
import { countVisit, isRobot, visitDay, visitsOn } from "./visits.ts";

// Visits to the site: a person opening pages counts once a day, each page open counts as a view, robots don't count,
// and only the totals outlive two days.
const owner = connect(process.env.FREEWHEEL_TEST_DATABASE_URL!);
const sql = withOwner(asApp(owner).sql, owner);
afterAll(() => owner.end());
const UA = "Mozilla/5.0 (Macintosh) Safari/605";

describe("site visits", () => {
  it("count a person once a day and every page they open, not robots", async () => {
    const now = new Date("2031-03-04T06:00:00Z");
    const day = visitDay(now);
    await owner.unsafe(`delete from bike.site_visits where day = $1`, [day]).catch(() => {});
    await owner.unsafe(`delete from bike.site_visitors where day = $1`, [day]).catch(() => {});
    await countVisit(sql, { path: "/", ip: "203.0.113.5", userAgent: UA, now });
    await countVisit(sql, { path: "/pricing", ip: "203.0.113.5", userAgent: UA, now });
    await countVisit(sql, { path: "/", ip: "198.51.100.7", userAgent: UA, now });
    await countVisit(sql, { path: "/", ip: "198.51.100.8", userAgent: "Googlebot/2.1", now });
    const v = await visitsOn(sql, day);
    expect([v.visitors, v.views]).toEqual([2, 3]);
    expect(v.pages[0]).toEqual({ path: "/", views: 2 });
    expect(isRobot(null)).toBe(true);
  });

  it("forget each visitor's mark after two days, keeping the totals", async () => {
    const old = new Date("2031-03-01T06:00:00Z");
    await countVisit(sql, { path: "/", ip: "203.0.113.9", userAgent: UA, now: old });
    await countVisit(sql, { path: "/", ip: "203.0.113.9", userAgent: UA, now: new Date("2031-03-05T06:00:00Z") });
    const v = await visitsOn(sql, visitDay(old));
    expect(v.visitors).toBe(0);
    expect(v.views).toBeGreaterThan(0);
  });
});
