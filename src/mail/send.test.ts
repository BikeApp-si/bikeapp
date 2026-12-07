import { afterEach, describe, expect, it, vi } from "vitest";
import { EmailError, emailProvider, mailRelay, NO_RELAY, orUnsent, send } from "./send.ts";

// From Bike 1's email/send.test.ts: Postmark in production, with a stand-in for its API: what is sent, and a refusal
// as an EmailError that a code-sending action turns into plain words. Freewheel has no SMTP relay: Postmark when its
// key is set, nothing otherwise (plan §9j, F13).

const EMAIL = { to: "maya@fernwood.dev", subject: "Your Bike code: K7P-2QX", text: "K7P-2QX", html: "<b>K7P-2QX</b>" };
const ok = () => vi.fn(async () => new Response(JSON.stringify({ ErrorCode: 0, Message: "OK" }), { status: 200 }));
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
const postmark = () => {
  vi.stubEnv("EMAIL_PROVIDER", "postmark");
  vi.stubEnv("EMAIL_API_KEY", "server-token");
  vi.stubEnv("EMAIL_FROM", "Bike <bike@bikeapp.si>");
};

describe("sending email through Postmark", () => {
  it("posts the email to Postmark's API on the outbound stream, with the server token", async () => {
    postmark();
    const fetch = ok();
    vi.stubGlobal("fetch", fetch);
    await send({ ...EMAIL, replyTo: "fernwood.12.0123456789abcdef@reply.bikeapp.si", headers: { "In-Reply-To": "<a@b>" } });
    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://api.postmarkapp.com/email");
    expect((init.headers as Record<string, string>)["X-Postmark-Server-Token"]).toBe("server-token");
    expect(JSON.parse(String(init.body))).toEqual({
      From: "Bike <bike@bikeapp.si>",
      ReplyTo: "fernwood.12.0123456789abcdef@reply.bikeapp.si",
      To: EMAIL.to,
      Subject: EMAIL.subject,
      TextBody: EMAIL.text,
      HtmlBody: EMAIL.html,
      MessageStream: "outbound",
      Headers: [{ Name: "In-Reply-To", Value: "<a@b>" }],
    });
  });

  it("sends attachments (a scheduled report's PDF) as Postmark's base64 Attachments", async () => {
    postmark();
    const fetch = ok();
    vi.stubGlobal("fetch", fetch);
    await send({ ...EMAIL, attachments: [{ name: "Spend by team.pdf", mime: "application/pdf", content: new TextEncoder().encode("%PDF-1.7") }] });
    const [, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(JSON.parse(String(init.body)).Attachments).toEqual([{ Name: "Spend by team.pdf", ContentType: "application/pdf", Content: Buffer.from("%PDF-1.7").toString("base64") }]);
  });

  it("a refusal (an account still waiting for approval) is an EmailError, and a code action says so plainly", async () => {
    postmark();
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ ErrorCode: 412, Message: "Your account is pending approval." }), { status: 422 })));
    await expect(send(EMAIL)).rejects.toThrow(EmailError);
    await expect(send(EMAIL)).rejects.toThrow("(422, 412): Your account is pending approval.");
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await orUnsent(() => send(EMAIL).then(() => "sent"), () => "unsent")).toBe("unsent");
  });

  it("Postmark out of reach is an EmailError too; other errors aren't hidden", async () => {
    postmark();
    vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(new TypeError("fetch failed"))));
    await expect(send(EMAIL)).rejects.toThrow("Postmark unreachable: fetch failed");
    await expect(orUnsent(() => Promise.reject(new Error("a bug")), () => "unsent")).rejects.toThrow("a bug");
  });

  it("refuses a provider it doesn't know, and Postmark without its key", async () => {
    vi.stubEnv("EMAIL_PROVIDER", "smtp");
    await expect(send(EMAIL)).rejects.toThrow("Email provider smtp isn't set up");
    vi.stubEnv("EMAIL_PROVIDER", "postmark");
    vi.stubEnv("EMAIL_API_KEY", "");
    await expect(send(EMAIL)).rejects.toThrow("Set EMAIL_API_KEY (the Postmark server token)");
  });
});

describe("no mail relay", () => {
  it("is the open Bike without SMTP_URL; the hosted service and dev keep Mailpit", () => {
    // Freewheel: no relay until Postmark's key is set, in every edition and in development.
    expect(emailProvider({})).toBe("none");
    expect(emailProvider({ EMAIL_API_KEY: "server-token" })).toBe("postmark");
    expect(emailProvider({ EMAIL_PROVIDER: "memory" })).toBe("memory");
    expect(mailRelay({})).toBe(false);
    expect(mailRelay({ EMAIL_PROVIDER: "memory" })).toBe(true);
  });

  it("sends nothing and says so, as an EmailError", async () => {
    vi.stubEnv("EMAIL_PROVIDER", "none");
    await expect(send({ to: "a@b.dev", subject: "s", text: "t", html: "h" })).rejects.toThrow(new EmailError(NO_RELAY));
  });
});
