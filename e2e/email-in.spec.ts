import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { E2E_INBOUND_SECRET } from "./env.ts";
import { host, mailAfter, mailSeen, ROOT, signIn } from "./helpers.ts";

// Email in (plan §9m, H2) on fernwood-h2: Wade turns on Customer contracts' address from its ⋯ menu, then forwards
// Juniper Health's signed contract to it, posted as Postmark posts an inbound email. The attachment is read as a
// dropped contract is (a recorded answer); the contract waits in his Inbox under By email; he checks it and adds it.
// Maya, who can't add contracts, gets a short answer instead; a stranger gets nothing.
test.describe.configure({ mode: "serial" });

const SUB = "fernwood-h2";
const shot = (page: Page, name: string) => page.screenshot({ path: `${tmpdir()}/freewheel-screens/h2-${name}.png` });
const PDF = readFileSync("test/files/Juniper Health signed contract.pdf").toString("base64");
let address = "";
let n = 0;

// An email as Postmark's inbound webhook posts it, with its password.
function emailIn(request: APIRequestContext, from: string, subject: string) {
  return request.post(`${ROOT}/email/inbound`, {
    headers: { authorization: `Basic ${Buffer.from(`postmark:${E2E_INBOUND_SECRET}`).toString("base64")}` },
    data: {
      FromFull: { Email: from, Name: "" },
      ToFull: [{ Email: address, Name: "" }],
      OriginalRecipient: address,
      Subject: subject,
      TextBody: "Signed copy attached.",
      Headers: [
        { Name: "Received-SPF", Value: "Pass (sender SPF authorized) identity=mailfrom" },
        { Name: "Message-ID", Value: `<h2-${++n}-${Date.now()}@mail.example>` },
      ],
      Attachments: [{ Name: "Juniper Health signed contract.pdf", ContentType: "application/pdf", Content: PDF, ContentLength: 0 }],
    },
  });
}

test("Wade turns on Customer contracts' address from its menu", async ({ page }) => {
  await signIn(page, SUB, "wade@fernwood.dev");
  await page.getByRole("link", { name: "Customer contracts" }).first().click();
  await page.getByRole("button", { name: "More" }).click();
  await page.getByRole("menuitem", { name: /Email in/ }).click();
  const dialog = page.getByRole("dialog", { name: "Email in" });
  await expect(dialog.getByText("Email in is off.")).toBeVisible();
  await dialog.getByRole("button", { name: "Turn on" }).click();
  const box = dialog.getByRole("textbox", { name: "Address" });
  await expect(box).toHaveValue(/^fernwood-h2\.in\.[a-z2-7]{24}@reply\.bikeapp\.si$/);
  address = await box.inputValue();
  await expect(dialog.getByRole("button", { name: "Turn off" })).toBeVisible();
  await shot(page, "a-address");
});

test("his forwarded contract waits in his Inbox, filled from the PDF, and Add saves it", async ({ page, request }) => {
  expect(await (await emailIn(request, "wade@fernwood.dev", "Fwd: Signed: Juniper Health")).json()).toEqual({ taken: true });
  await signIn(page, SUB, "wade@fernwood.dev");
  await page.getByRole("link", { name: /^Inbox/ }).click();
  const byEmail = page.getByRole("region", { name: "By email" });
  await byEmail.getByRole("link", { name: /Fwd: Signed: Juniper Health · Check and add/ }).click();
  await expect(page.getByLabel("Customer")).toHaveValue("Juniper Health");
  await expect(page.getByLabel("Value a year")).toHaveValue(/42,000/);
  await expect(page.getByRole("link", { name: "Juniper Health signed contract.pdf" })).toBeVisible();
  await shot(page, "b-proposed");
  await page.getByRole("button", { name: /^Add / }).click();
  await page.waitForURL(/\/a\/.+row=/);
  await expect(page.getByRole("cell", { name: "Juniper Health" }).first()).toBeVisible();
  await page.goto(host(SUB, "/inbox"));
  await expect(page.getByRole("region", { name: "By email" })).toHaveCount(0);
});

test("Maya can't add contracts: nothing waits, and she is told why; a stranger is left unread", async ({ page, request }) => {
  test.setTimeout(150_000); // the outbox is sent once a minute
  const seen = await mailSeen("maya@fernwood.dev");
  expect(await (await emailIn(request, "maya@fernwood.dev", "Contract for Acme")).json()).toEqual({ taken: true });
  const answer = await mailAfter("maya@fernwood.dev", seen, "Re: Contract for Acme", 90_000);
  expect(answer.text).toContain("You can't add contracts in Customer contracts, so nothing was proposed from your email.");
  await signIn(page, SUB, "maya@fernwood.dev");
  await page.goto(host(SUB, "/inbox"));
  await expect(page.getByRole("region", { name: "By email" })).toHaveCount(0);
  expect(await (await emailIn(request, "mallory@evil.example", "Invoice")).json()).toEqual({ taken: false });
});
