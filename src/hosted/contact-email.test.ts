import { describe, expect, it } from "vitest";
import { contactEmail } from "./contact-email.ts";

// From Bike 1: the contact form's email (bikeapp.si/contact): to whoever reads it, the sender as Reply-To, nothing left out.
describe("the contact email", () => {
  it("names the sender, says the message, and replies go to the sender", () => {
    const email = contactEmail({ name: "Rosa Park", email: "rosa@parkside.test", company: "Parkside", message: "Line one\nLine two" }, "hello@bikeapp.si");
    expect(email).toMatchObject({ to: "hello@bikeapp.si", replyTo: "rosa@parkside.test", subject: "Contact: Rosa Park, Parkside" });
    for (const line of ["Name: Rosa Park", "Email: rosa@parkside.test", "Company: Parkside", "Message: Line one\nLine two"]) expect(email.text).toContain(line);
  });

  it("says Setup call when it came from Book a 30-minute setup", () => {
    const email = contactEmail({ name: "Rosa Park", email: "rosa@parkside.test", company: "", message: "A call, please.", topic: "setup" }, "hello@bikeapp.si");
    expect(email.subject).toBe("Setup call: Rosa Park");
    expect(email.text).toMatch(/^A setup call request/);
  });

  it("leaves out a company not given, and shows what was typed as text, never as markup", () => {
    const email = contactEmail({ name: "Mallory", email: "m@evil.test", company: "", message: '<script>alert("x")</script>' }, "hello@bikeapp.si");
    expect(email.subject).toBe("Contact: Mallory");
    expect(email.text).not.toContain("Company:");
    expect(email.html).not.toContain("<script>");
    expect(email.html).toContain("&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;");
  });
});
