// The service the flows run against: the open Bike (src/main.ts) with the outbox on its own port. The hosted service
// (sign-up, the website) is started by e2e/hosted-server.ts when it is there.
import { serveOutbox } from "./outbox-server.ts";

serveOutbox(Number(process.env.E2E_MAIL_PORT));
const { start } = await import("../src/main.ts");
await start();
