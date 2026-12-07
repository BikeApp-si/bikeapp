import { describe, expect, it } from "vitest";
import { connect } from "./db.ts";

// Production's database addresses end in sslmode=verify-full (Amazon's certificates, trusted through
// NODE_EXTRA_CA_CERTS): the connection must insist on TLS and check the certificate and the host name.
describe("the connection's TLS", () => {
  const base = process.env.FREEWHEEL_TEST_DATABASE_URL!;
  const withMode = (mode: string) => `${base}${base.includes("?") ? "&" : "?"}sslmode=${mode}`;
  const sslOf = (url: string) => (connect(url) as unknown as { options: { ssl: unknown } }).options.ssl;

  it("reads sslmode from the address", () => {
    expect(sslOf(withMode("verify-full"))).toBe("verify-full");
    expect(sslOf(withMode("require"))).toBe("require");
    expect(sslOf(base)).toBe(false);
  });

  // The test servers have no certificate a client could trust: no TLS at all (compose.yaml), or a self-signed one.
  // Either way verify-full must refuse, where require (TLS, nothing checked) goes on if the server offers TLS.
  it("verify-full refuses a server whose certificate it can't check, rather than going on", async () => {
    const plain = connect(base);
    const [row] = await plain<{ ssl: string }[]>`select current_setting('ssl') as ssl`;
    const ssl = row!.ssl;
    await plain.end();
    const strict = connect(withMode("verify-full"));
    await expect(strict`select 1`).rejects.toThrow(ssl === "on" ? /certificate/i : /ssl/i);
    await strict.end();
    if (ssl !== "on") return;
    const loose = connect(withMode("require"));
    expect((await loose<{ ok: number }[]>`select 1 as ok`)[0]!.ok).toBe(1);
    await loose.end();
  });
});
