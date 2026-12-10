import { expect, test } from "@playwright/test";
import { host, signIn } from "./helpers.ts";

// Bike's MCP server (M36). Wade makes a key in Settings › MCP (and later one named Cursor); the line to add Bike to Claude Code shows it
// once. Through it, his AI lists the apps and adds an expense, which the table shows; once he revokes the key, the
// server refuses it.

const SUB = "fernwood-mcp";

test("Wade makes a key, adds an expense through it, and revokes it", async ({ page, request }) => {
  await signIn(page, SUB, "wade@fernwood.dev");
  await page.goto(host(SUB, "/settings/mcp"));
  await page.getByRole("button", { name: "Make a key" }).click();
  const line = page.locator("code").filter({ hasText: "claude mcp add" });
  await expect(line).toContainText(`${SUB}.`);
  const key = (await line.textContent())!.match(/Bearer (bike_\S+?)"/)![1]!;

  const call = (name: string, args: Record<string, unknown> = {}) =>
    request.post(host(SUB, "/mcp"), {
      headers: { authorization: `Bearer ${key}`, accept: "application/json, text/event-stream" },
      data: { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } },
    });
  const apps = await (await call("list_apps")).json();
  expect(apps.result.content[0].text).toContain('"name": "Spend"');
  const added = await (await call("add_row", { app: "Spend", sheet: "Expenses", values: { "What for": "Taxi from the airport", Date: "2026-10-26", Amount: 42, Category: "Travel" } })).json();
  expect(added.result.isError, added.result.content[0].text).toBeFalsy();

  await page.goto(host(SUB, "/audit"));
  await expect(page.getByText(/via Claude Code/).first()).toBeVisible();

  await page.goto(host(SUB, "/settings/mcp"));
  await expect(page.getByText(/Claude Code · Wade/)).toBeVisible();
  await page.getByRole("button", { name: "Revoke" }).click();
  await expect(page.getByRole("button", { name: "Revoke" })).toHaveCount(0);
  expect((await call("list_apps")).status()).toBe(401);

  // A key named for another AI: its address and header, no Claude Code line, and listed by its name.
  await page.getByLabel("Key name").fill("Cursor");
  await page.getByRole("button", { name: "Make a key" }).click();
  await expect(page.getByText("Give Cursor this address. The key is shown only now.")).toBeVisible();
  await expect(page.locator("code").filter({ hasText: "/mcp" })).toContainText(`${SUB}.`);
  await expect(page.locator("code").filter({ hasText: "Authorization: Bearer bike_" })).toBeVisible();
  // Each line has its own Copy, which copies it exactly.
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  const header = (await page.locator("code").filter({ hasText: "Authorization: Bearer bike_" }).innerText()).trim();
  await page.locator("div").filter({ has: page.locator("code", { hasText: "Authorization: Bearer bike_" }) }).last().getByRole("button", { name: "Copy" }).click();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(header);
  await expect(page.locator("code").filter({ hasText: "claude mcp add" })).toHaveCount(0);
  await expect(page.getByText(/Cursor · Wade/)).toBeVisible();
});
