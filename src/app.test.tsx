import { describe, expect, it } from "vitest";
import { createApp, Page } from "./app.tsx";

describe("the service", () => {
  it("answers the health check", async () => {
    const res = await createApp().request("/healthz");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
  });

  it("draws a page on the server, escaping what it is given", () => {
    const html = String(<Page title="Fernwood">{"<script>x</script>"}</Page>);
    expect(html).toContain("<title>Fernwood</title>");
    expect(html).toContain("&lt;script&gt;x&lt;/script&gt;");
  });
});
