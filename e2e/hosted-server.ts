// The hosted service (bikeapp.si: the website, sign-up, AI credits) for the flows, with the outbox on its own port.
import { serveOutbox } from "./outbox-server.ts";

serveOutbox(Number(process.env.E2E_MAIL_PORT));
await import("../src/hosted/main.ts");
