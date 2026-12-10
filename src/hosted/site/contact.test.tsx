import { asApp } from "../../../test/app-role.ts";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../../app.tsx";
import { connect } from "../../db.ts";
import { outbox } from "../../mail/send.ts";
import { hostedRoutes } from "../web.tsx";
import { visibleText } from "./visible-text.ts";

// bikeapp.si/contact (F17; Bike 1's tests/e2e/contact.spec.ts): sending the form emails APPLY_TO with the sender as
// Reply-To, and a thank-you takes the form's place. The old /apply address leads here. A bot filling the hidden field
// gets the thank-you and sends nothing.
const sql = connect(process.env.FREEWHEEL_TEST_DATABASE_URL!);
afterAll(() => sql.end());
const ROOT = "localhost:3200";
const app = createApp({ ...asApp(sql), rootHost: ROOT, hosted: { routes: hostedRoutes } });
const TO = "wade@bikeapp.si";
process.env.APPLY_TO = TO;

// Each run from its own network address, so the hourly limit never meets an earlier run.
const ip = `10.${Date.now() % 250}.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}`;
const post = (fields: Record<string, string>) =>
  app.request("/contact", { method: "POST", headers: { host: ROOT, origin: `http://${ROOT}`, "x-forwarded-for": ip }, body: new URLSearchParams(fields) });

beforeEach(() => void outbox().splice(0));

describe("the contact form", () => {
  it("emails the message to APPLY_TO, ready to answer with Reply, and thanks the sender", async () => {
    const page = await (await app.request("/contact", { headers: { host: ROOT } })).text();
    expect(page).toMatch(/<h1[^>]*>Contact <span[^>]*>us<\/span><\/h1>/);
    for (const label of ["Your name", "Email", "Company (optional)", "Message", "Send"]) expect(visibleText(page)).toContain(label);

    const res = await post({ name: "Rosa Park", email: "Rosa@gmail.com", company: "Parkside", message: "We run three clinics. Can Bike handle shifts?", website: "" });
    expect(res.status).toBe(200);
    const text = visibleText(await res.text());
    expect(text).toContain("Thanks, Rosa.");
    expect(text).toContain("We’ll reply to rosa@gmail.com within a few days.");
    expect(outbox()).toHaveLength(1);
    const mail = outbox()[0]!;
    expect(mail.to).toBe(TO);
    expect(mail.replyTo).toBe("rosa@gmail.com");
    expect(mail.subject).toBe("Contact: Rosa Park, Parkside");
    for (const line of ["Name: Rosa Park", "Company: Parkside", "Message: We run three clinics. Can Bike handle shifts?"]) expect(mail.text).toContain(line);
  });

  it("from Book a 30-minute setup: the message is filled in, and the email says Setup call", async () => {
    const page = await (await app.request("/contact?topic=setup", { headers: { host: ROOT } })).text();
    expect(page).toContain("I’d like a 30-minute setup call for my company.</textarea>");
    expect(page).toContain('name="topic" value="setup"');
    expect(await (await app.request("/contact?topic=other", { headers: { host: ROOT } })).text()).not.toContain('name="topic"');

    const res = await post({ name: "Rosa Park", email: "rosa@gmail.com", company: "Parkside", message: "I’d like a 30-minute setup call for my company.", topic: "setup", website: "" });
    expect(res.status).toBe(200);
    expect(visibleText(await res.text())).toContain("Thanks, Rosa.");
    expect(outbox()[0]!.subject).toBe("Setup call: Rosa Park, Parkside");
    expect(outbox()[0]!.text).toContain("A setup call request");
  });

  it("asks for a missing message, keeping what was typed, and sends nothing", async () => {
    const res = await post({ name: "Rosa Park", email: "rosa@gmail.com", company: "", message: " " });
    expect(res.status).toBe(400);
    const html = await res.text();
    expect(visibleText(html)).toContain("Please write your message.");
    expect(html).toContain('value="Rosa Park"');
    expect(outbox()).toHaveLength(0);
  });

  it("thanks a bot that fills the hidden field, and sends nothing", async () => {
    const res = await post({ name: "Rosa Park", email: "rosa@gmail.com", company: "Botco", message: "Hello", website: "http://spam.test" });
    expect(res.status).toBe(200);
    expect(visibleText(await res.text())).toContain("Thanks, Rosa.");
    expect(outbox()).toHaveLength(0);
  });

  it("refuses a form posted from another site", async () => {
    const res = await app.request("/contact", { method: "POST", headers: { host: ROOT, origin: "https://elsewhere.test" }, body: new URLSearchParams({ name: "Rosa", email: "rosa@gmail.com", message: "Hi" }) });
    expect(res.status).toBe(403);
    expect(outbox()).toHaveLength(0);
  });

  it("the old /apply address leads to Contact", async () => {
    const res = await app.request("/apply", { headers: { host: ROOT } });
    expect(res.status).toBe(303);
    expect(res.headers.get("location")).toBe("/contact");
  });
});
