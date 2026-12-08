// The emails the service sent while EMAIL_PROVIDER=memory, served on their own port (E2E_MAIL_PORT) for the flows to
// read codes from: the flows' Mailpit. Only e2e/server.ts starts it; nothing in src/ does, so no running Bike has it.
import { createServer } from "node:http";
import { outbox } from "../src/mail/send.ts";

export function serveOutbox(port: number) {
  createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://x");
    if (req.method === "DELETE") {
      outbox().splice(0);
      return res.end("[]");
    }
    const to = url.searchParams.get("to");
    const mail = outbox()
      .map((m, id) => ({ id, to: m.to, subject: m.subject, text: m.text, html: m.html, replyTo: m.replyTo ?? null, attachments: (m.attachments ?? []).map((a) => a.name) }))
      .filter((m) => !to || m.to.toLowerCase() === to.toLowerCase());
    res.setHeader("content-type", "application/json");
    res.end(JSON.stringify(mail));
  }).listen(port, "127.0.0.1");
}
