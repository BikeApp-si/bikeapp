import { expect, test } from "@playwright/test";
import { ROOT, host, signIn } from "./helpers.ts";

// Done when, by URL: a Fernwood session never opens Acme.
test("a Fernwood session doesn't reach Acme, even with its cookie copied over", async ({ page, context }) => {
  await signIn(page, "fernwood", "wade@fernwood.dev");

  // The cookie is set on fernwood's host only.
  expect(await context.cookies(host("acme"))).toEqual([]);
  await page.goto(host("acme", "/home"));
  await page.waitForURL(host("acme", "/login"));

  // Copying the cookie by hand to acme's host doesn't help: the session belongs to Fernwood.
  const [session] = (await context.cookies(host("fernwood"))).filter((c) => c.name === "bike_session");
  await context.addCookies([{ ...session!, domain: "acme.localhost" }]);
  await page.goto(host("acme", "/home"));
  await page.waitForURL(host("acme", "/login"));
  await expect(page.getByRole("heading", { name: "Welcome back" })).toBeVisible();
});

test("internal paths can't be reached by URL on any host", async ({ request }) => {
  for (const url of [`${ROOT}/ws/acme/home`, `${ROOT}/ws/fernwood/home`, host("fernwood", "/ws/acme/home"), host("fernwood", "/site/signup")]) {
    expect((await request.get(url, { maxRedirects: 0 })).status(), url).toBe(404);
  }
});

test("the health check answers on any address, and says nothing else", async ({ request }) => {
  for (const url of [`${ROOT}/healthz`, host("fernwood", "/healthz"), host("no-such-company", "/healthz"), `${ROOT}/healthz/full`]) {
    const res = await request.get(url);
    expect(res.status(), url).toBe(200);
    expect(await res.text()).toBe("ok");
  }
});

test("X4: an unknown address, answered as not found with its page", async ({ page }) => {
  const res = await page.goto(host("fernwod", "/home"));
  expect(res?.status()).toBe(404);
  await expect(page.getByRole("heading", { name: "No workspace at this address" })).toBeVisible();
  await expect(page.getByText("Check the address, or ask your admin for your company’s Bike address.")).toBeVisible();
});
