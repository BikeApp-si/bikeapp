import { createServer, type AddressInfo } from "node:net";
import { afterEach, describe, expect, it, vi } from "vitest";
import { EmailError, emailProvider, mailRelay, NO_RELAY, orUnsent, send, undeliverable } from "./send.ts";

// From Bike 1's email/send.test.ts: Postmark in production, with a stand-in for its API: what is sent, and a refusal
// as an EmailError that a code-sending action turns into plain words. Postmark when its key is set; the company's own
// mail relay (SMTP_URL) on its own server (F20); nothing otherwise.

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
  it("never sends to an example address (sample teams), and says it's permanent", async () => {
    postmark();
    const fetch = ok();
    vi.stubGlobal("fetch", fetch);
    const refused = await send({ ...EMAIL, to: "krishna@fernwood.example" }).catch((e: EmailError) => e);
    expect(refused).toBeInstanceOf(EmailError);
    expect((refused as EmailError).permanent).toBe(true);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("knows the addresses set aside for examples and tests, and no others", () => {
    for (const a of ["a@fernwood.example", "a@x.test", "a@x.invalid", "a@localhost", "a@x.localhost", "a@example.com", "a@mail.example.org", " A@EXAMPLE.NET "])
      expect(undeliverable(a), a).toBe(true);
    for (const a of ["maya@fernwood.dev", "a@kestrel.sg", "a@myexample.com", "a@example.co", "a@testing.io"]) expect(undeliverable(a), a).toBe(false);
  });

  it("an inactive recipient (406, after a hard bounce) is a permanent refusal; a pending account (412) isn't", async () => {
    postmark();
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ ErrorCode: 406, Message: "You tried to send to recipient(s) that have been marked as inactive." }), { status: 422 })));
    expect(((await send(EMAIL).catch((e: EmailError) => e)) as EmailError).permanent).toBe(true);
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ ErrorCode: 412, Message: "Your account is pending approval." }), { status: 422 })));
    expect(((await send(EMAIL).catch((e: EmailError) => e)) as EmailError).permanent).toBe(false);
  });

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
    vi.stubEnv("EMAIL_PROVIDER", "sendgrid");
    await expect(send(EMAIL)).rejects.toThrow("Email provider sendgrid isn't set up");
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
    expect(emailProvider({ SMTP_URL: "smtp://relay:587" })).toBe("smtp");
    expect(emailProvider({ EMAIL_PROVIDER: "memory" })).toBe("memory");
    expect(mailRelay({})).toBe(false);
    expect(mailRelay({ EMAIL_PROVIDER: "memory" })).toBe(true);
  });

  it("sends nothing and says so, as an EmailError", async () => {
    vi.stubEnv("EMAIL_PROVIDER", "none");
    await expect(send({ to: "a@b.dev", subject: "s", text: "t", html: "h" })).rejects.toThrow(new EmailError(NO_RELAY));
  });
});

// A mail relay that takes every message and keeps what it was sent (enough SMTP for one plain, unencrypted send).
async function relay(refuse = false) {
  const got: string[] = [];
  const server = createServer((socket) => {
    let data = false;
    let body = "";
    socket.write("220 relay ready\r\n");
    socket.on("data", (chunk) => {
      for (const line of chunk.toString().split("\r\n")) {
        if (data) {
          if (line === ".") {
            data = false;
            got.push(body);
            socket.write("250 queued\r\n");
          } else body += `${line}\n`;
          continue;
        }
        const verb = line.slice(0, 4).toUpperCase();
        if (verb === "EHLO" || verb === "HELO") socket.write("250 relay\r\n");
        else if (verb === "MAIL") socket.write(refuse ? "550 not allowed to send for this domain\r\n" : "250 ok\r\n");
        else if (verb === "RCPT") socket.write("250 ok\r\n");
        else if (verb === "DATA") (data = true), socket.write("354 go on\r\n");
        else if (verb === "QUIT") socket.end("221 bye\r\n");
        else if (line) socket.write("250 ok\r\n");
      }
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  return { got, url: `smtp://127.0.0.1:${(server.address() as AddressInfo).port}?ignoreTLS=true`, close: () => server.close() };
}

describe("sending email through the company's own mail relay (SMTP)", () => {
  it("sends the email from EMAIL_FROM, with its reply address and headers", async () => {
    const r = await relay();
    vi.stubEnv("EMAIL_PROVIDER", "");
    vi.stubEnv("EMAIL_API_KEY", "");
    vi.stubEnv("SMTP_URL", r.url);
    vi.stubEnv("EMAIL_FROM", "Bike <bike@acme.example>");
    try {
      await send({ ...EMAIL, replyTo: "fernwood.12.0123456789abcdef@reply.acme.example", headers: { "In-Reply-To": "<a@b>" } });
      expect(r.got).toHaveLength(1);
      const msg = r.got[0]!;
      expect(msg).toMatch(/^From: Bike <bike@acme\.example>$/m);
      expect(msg).toMatch(/^To: maya@fernwood\.dev$/m);
      expect(msg).toMatch(/^Subject: Your Bike code: K7P-2QX$/m);
      expect(msg).toMatch(/^Reply-To: fernwood\.12\.0123456789abcdef@reply\.acme\.example$/m);
      expect(msg).toMatch(/^In-Reply-To: <a@b>$/m);
    } finally {
      r.close();
    }
  });

  it("a refusal is an EmailError, in words", async () => {
    const r = await relay(true);
    vi.stubEnv("EMAIL_PROVIDER", "smtp");
    vi.stubEnv("SMTP_URL", r.url.replace("smtp://", "smtp://x@"));
    try {
      await expect(send(EMAIL)).rejects.toThrow(/The mail relay refused the email/);
    } finally {
      r.close();
    }
  });
});
