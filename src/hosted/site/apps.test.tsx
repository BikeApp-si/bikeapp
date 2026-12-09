import { asApp } from "../../../test/app-role.ts";
import { afterAll, describe, expect, it } from "vitest";
import { createApp } from "../../app.tsx";
import { connect } from "../../db.ts";
import { hostedRoutes } from "../web.tsx";

// The Apps page and the gallery on the root address. From Bike 1's tests/e2e/site.spec.ts (the Apps page) and the
// gallery's pages (app/site/gallery): a set that isn't listed is a 404.
const sql = connect(process.env.FREEWHEEL_TEST_DATABASE_URL!);
afterAll(() => sql.end());
const ROOT = "localhost:3200";
const app = createApp({ ...asApp(sql), rootHost: ROOT, hosted: { routes: hostedRoutes } });
const get = (path: string) => app.request(path, { headers: { host: ROOT } });

describe("the Apps page", () => {
  it("the Apps page: the way there from the home page, schools among its industries, and that Bike is early", async () => {
    const res = await get("/apps");
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toMatch(/<h3[^>]*>Schools<\/h3>/);
    expect(html).toContain("Bike is in early development and running a pilot");
    expect(html).not.toContain("Many more");
    expect(html).toContain('<a href="/features">Features page</a>');
    expect(html).toContain('href="/gallery"');
  });
});

describe("the gallery's pages", () => {
  it("lists the listed sets and opens each; an unknown set is a 404", async () => {
    const list = await get("/gallery");
    expect(list.status).toBe(200);
    const listed = await list.text();
    expect(listed).toContain('href="/gallery/cbse-school"');
    expect(listed).toContain('href="/gallery/services-firm"');
    const school = await get("/gallery/cbse-school");
    expect(school.status).toBe(200);
    expect(await school.text()).toContain("Who does what");
    expect((await get("/gallery/nothing")).status).toBe(404);
    expect((await get("/gallery/..%2Fsrc")).status).toBe(404);
  });
});
