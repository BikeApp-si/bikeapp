import { asApp } from "../../../test/app-role.ts";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { EMAIL, seedSales, TODAY } from "../../../test/dashboards.ts";
import { NoModel, TRY_AGAIN, useProvider } from "../../ai/gateway.ts";
import { EXAMPLE } from "../../ai/prompts/dashboard-designer@1.ts";
import { createApp } from "../../app.tsx";
import { connect } from "../../db.ts";
import { Browser, hostOf, ROOT } from "../test-browser.ts";
import { NOT_SAVED, SUMMARY_WAITS } from "./dashboards.tsx";

// Dashboards through the service (G3), as the app's own database role: Ada, an admin, proposes one from words and
// sees its preview with her numbers; nothing is listed until Save. Maya, who sees only her own deals, opens it and
// gets her own numbers, nothing of Payroll, and no way to change it; her summary waits when there's no AI. Ada renames
// and deletes it.

const sql = connect(process.env.FREEWHEEL_TEST_DATABASE_URL!);
const C = "t-dashboard-pages";
const app = createApp({ ...asApp(sql), rootHost: ROOT, now: () => TODAY });
const host = hostOf(C);
let answers: unknown[] = [];
let id = "";

beforeAll(async () => {
  vi.stubEnv("AI_MODEL_LARGE", "claude-opus-5-5");
  vi.stubEnv("AI_MODEL_SMALL", "claude-haiku-5-5");
  await seedSales(sql, C);
  useProvider({
    call: async () => {
      const a = answers.shift();
      if (a instanceof Error) throw a;
      return { model: "claude-opus-5-5", text: JSON.stringify(a), stop: "done", usage: { tokensIn: 1, tokensOut: 1, cacheRead: 0, cacheWrite: 0 }, ms: 1 };
    },
  });
}, 60_000);
afterAll(async () => {
  useProvider(null);
  vi.unstubAllEnvs();
  await sql.end();
});

describe("Dashboards", () => {
  it("Ada proposes one from words, sees the preview with her numbers, and saves it", async () => {
    const b = new Browser(app, "10.43.0.1");
    await b.signIn(C, EMAIL.ada);
    const none = await b.go(host, "/dashboards");
    expect(none.html).toContain("No dashboards yet");
    expect(none.html).toContain('href="/dashboards/new"');
    expect(none.html).toContain('aria-current="page"');

    const page = await b.go(host, "/dashboards/new");
    expect(page.html).toContain('hx-post="/dashboards/new/preview"');

    answers = [{ foo: 1 }, { foo: 2 }];
    expect((await b.part(C, "/dashboards/new/preview", { prompt: "Sales" })).html).toContain(TRY_AGAIN.replace("'", "&#39;"));

    answers = [EXAMPLE];
    const preview = await b.part(C, "/dashboards/new/preview", { prompt: "A sales dashboard: open deals by stage, won this month, a line of deals won by month, the five biggest open deals, and a summary." });
    expect(preview.html).toContain(NOT_SAVED);
    expect(preview.html).toContain("$65,000");
    expect(preview.html).toContain("Last month: $10,000 · up 550%");
    expect(preview.html).toContain('aria-label="Five biggest open deals"');
    expect(preview.html).not.toContain("Refresh summary");
    expect((await b.go(host, "/dashboards")).html).toContain("No dashboards yet");

    // A new dashboard starts with its maker only.
    expect(preview.html).toMatch(/<option value="me" selected="">Only its maker<\/option>|<option value="me" selected>/);
    const draft = /name="draft" value="([^"]+)"/.exec(preview.html)![1]!;
    // The same preview opens from a link (make_dashboard's).
    expect((await b.go(host, `/dashboards/new?draft=${draft}`)).html).toContain("Last month: $10,000 · up 550%");
    const saved = await b.part(C, "/dashboards/new/save", { draft, seen: "everyone" });
    expect(saved.status).toBe(204);
    id = /^\/dashboards\/(.+)$/.exec(saved.res.headers.get("HX-Redirect")!)![1]!;

    const list = await b.go(host, "/dashboards");
    expect(list.html).toContain(`href="/dashboards/${id}"`);
    expect(list.html).toContain("Everyone");
    expect(list.html).toContain("Ada Lovelace");
    const shown = await b.go(host, `/dashboards/${id}`);
    expect(shown.html).toContain(`href="/dashboards/${id}/change"`);
    expect(shown.html).toContain("Refresh summary");
  });

  it("Maya gets her own numbers and can't change it; with no AI her summary waits and the tiles stay", async () => {
    const b = new Browser(app, "10.43.0.2");
    await b.signIn(C, EMAIL.maya);
    const list = await b.go(host, "/dashboards");
    expect(list.html).toContain('href="/dashboards"');
    expect(list.html).toContain(`href="/dashboards/${id}"`);
    expect(list.html).not.toContain("New dashboard");

    const shown = await b.go(host, `/dashboards/${id}`);
    expect(shown.html).toContain("$40,000");
    expect(shown.html).not.toContain("$65,000");
    expect(shown.html).not.toContain("Globex");
    expect(shown.html).not.toContain(`/dashboards/${id}/change`);

    // The admins' pages and their parts aren't there for her.
    for (const path of ["/dashboards/new", `/dashboards/${id}/change`]) expect((await b.go(host, path)).status).toBe(404);
    for (const path of ["/dashboards/new/save", `/dashboards/${id}/change/delete`, `/dashboards/${id}/change/rename`]) expect((await b.part(C, path, { draft: "x", title: "Mine" })).status).toBe(404);

    answers = [new NoModel()];
    const waits = await b.part(C, `/dashboards/${id}/summary`, {});
    expect(waits.html).toContain(SUMMARY_WAITS);
    answers = [{ summary: "You won **$40,000** this month." }];
    const written = await b.part(C, `/dashboards/${id}/summary`, {});
    expect(written.html).toContain("You won <b class=\"font-semibold\">$40,000</b> this month.");
    expect(written.html).toContain("Written Dec 9");
  });

  it("Ada renames and deletes it", async () => {
    const b = new Browser(app, "10.43.0.3");
    await b.signIn(C, EMAIL.ada);
    const change = await b.go(host, `/dashboards/${id}/change`);
    expect(change.html).toContain(`hx-post="/dashboards/${id}/change/preview"`);
    // Ada hasn't written a summary of her own yet.
    expect(change.html).not.toContain("You won");
    expect((await b.part(C, `/dashboards/${id}/change/rename`, { title: "" })).html).toContain("Give the dashboard a name.");
    expect((await b.part(C, `/dashboards/${id}/change/rename`, { title: "Pipeline" })).status).toBe(204);
    expect((await b.go(host, "/dashboards")).html).toContain("Pipeline");
    const gone = await b.part(C, `/dashboards/${id}/change/delete`, {});
    expect(gone.res.headers.get("HX-Redirect")).toBe(`/dashboards?deleted=${id}`);
    const after = await b.go(host, `/dashboards?deleted=${id}`);
    expect(after.html).toContain("No dashboards yet");
    expect(after.html).toContain(`hx-post="/dashboards/${id}/restore"`);
    expect((await b.go(host, `/dashboards/${id}`)).status).toBe(404);
    // Undo: it's back.
    const back = await b.part(C, `/dashboards/${id}/restore`, {});
    expect(back.res.headers.get("HX-Redirect")).toBe(`/dashboards/${id}`);
    expect((await b.go(host, `/dashboards/${id}`)).status).toBe(200);
  });
});
