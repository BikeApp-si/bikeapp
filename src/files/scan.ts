// The virus check every upload passes before it is kept (Bike 1's server/files/scan.ts), as a provider: "clamd" when
// CLAMD_HOST is set (ClamAV's daemon over TCP, CLAMD_PORT or 3310), else "none", and then nothing is said about
// scanning anywhere. When clamd can't be reached the upload is refused, never kept unchecked.
import { connect } from "node:net";

export type ScanResult = { clean: true } | { clean: false; found: string };
export class ScanUnavailable extends Error {}
export type Scanner = { kind: "clamd" | "none"; scan(body: Uint8Array): Promise<ScanResult> };

const TIMEOUT_MS = 30_000;
const CHUNK = 64 * 1024;

export function scannerFrom(env: Record<string, string | undefined> = process.env): Scanner {
  const host = env.CLAMD_HOST;
  if (!host) return { kind: "none", scan: async () => ({ clean: true }) };
  const port = Number(env.CLAMD_PORT ?? 3310);
  return { kind: "clamd", scan: (body) => clamd(body, host, port) };
}

// Read when used, so a change of settings is seen at once.
export const scan = (body: Uint8Array) => scannerFrom().scan(body);

// clamd's INSTREAM: "zINSTREAM\0", then chunks each led by its length (4 bytes, big-endian), then a zero length. The
// reply is "stream: OK" or "stream: <name> FOUND".
function clamd(body: Uint8Array, host: string, port: number): Promise<ScanResult> {
  return new Promise((resolve, reject) => {
    const socket = connect({ host, port });
    let reply = "";
    const fail = (why: string) => {
      socket.destroy();
      reject(new ScanUnavailable(why));
    };
    socket.setTimeout(TIMEOUT_MS, () => fail("clamd timed out"));
    socket.on("error", (e) => fail(e.message));
    socket.on("connect", () => {
      socket.write("zINSTREAM\0");
      for (let at = 0; at < body.length; at += CHUNK) {
        const part = body.subarray(at, at + CHUNK);
        const size = Buffer.alloc(4);
        size.writeUInt32BE(part.length);
        socket.write(size);
        socket.write(part);
      }
      socket.write(Buffer.alloc(4));
    });
    socket.on("data", (d) => (reply += d.toString("utf8")));
    socket.on("end", () => {
      const text = reply.replace(/\0/g, "").trim();
      const found = /^stream: (.+) FOUND$/.exec(text);
      if (text === "stream: OK") resolve({ clean: true });
      else if (found) resolve({ clean: false, found: found[1]! });
      else reject(new ScanUnavailable(`clamd said “${text}”`));
    });
  });
}
