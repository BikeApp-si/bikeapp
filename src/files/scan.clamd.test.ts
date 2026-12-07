import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { EICAR, standInClamd } from "../../test/clamd-stand-in.ts";
import { scan, scannerFrom, ScanUnavailable } from "./scan.ts";

// Bike 1's server/files/scan.clamd.test.ts, against a stand-in for ClamAV's daemon (test/clamd-stand-in.ts) that
// speaks its protocol: a clean file passes, the EICAR test file is found, and no scanner at the address means no
// upload. With no CLAMD_HOST there is no scanner at all.

let stand: Awaited<ReturnType<typeof standInClamd>>;
const env = { ...process.env };
beforeAll(async () => {
  stand = await standInClamd();
  Object.assign(process.env, { CLAMD_HOST: "127.0.0.1", CLAMD_PORT: String(stand.port) });
});
afterAll(async () => {
  process.env = { ...env };
  await stand.close();
});

describe("ClamAV", () => {
  it("passes a clean file and finds the EICAR test file, in small and chunked streams", async () => {
    expect(await scan(new TextEncoder().encode("Name,Amount\nTaxi,42.50\n"))).toEqual({ clean: true });
    expect(await scan(new TextEncoder().encode(EICAR))).toEqual({ clean: false, found: expect.stringMatching(/Eicar/i) });
    const big = new Uint8Array(200 * 1024).fill(0x41);
    expect(await scan(big)).toEqual({ clean: true });
  }, 30_000);

  it("refuses rather than letting a file through when no scanner answers", async () => {
    process.env.CLAMD_PORT = "3999";
    await expect(scan(new TextEncoder().encode("hello"))).rejects.toBeInstanceOf(ScanUnavailable);
    process.env.CLAMD_PORT = String(stand.port);
  });
});

describe("no scanner", () => {
  it("is none without CLAMD_HOST, and lets every file through", async () => {
    const none = scannerFrom({});
    expect(none.kind).toBe("none");
    expect(await none.scan(new TextEncoder().encode(EICAR))).toEqual({ clean: true });
    expect(scannerFrom({ CLAMD_HOST: "clamav" }).kind).toBe("clamd");
  });
});
