import { createHash, randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { asApp } from "../../test/app-role.ts";
import { createApp } from "../app.tsx";
import { connect } from "../db.ts";
import { freshCompany, resetAuth } from "../auth/test-helpers.ts";
import { listAgents } from "../kernel/agents.ts";
import { schemaFor } from "../tables/apply.ts";
import { Browser, hostOf, ROOT } from "../web/test-browser.ts";
import { allowedRedirect } from "./oauth.tsx";

// Connecting an app by signing in (S5): what claude.ai does. It registers, sends an admin to allow it on the
// company's own address, trades the code with its PKCE verifier, and gets an agent's key that /mcp takes like any other.

const sql = connect(process.env.FREEWHEEL_TEST_DATABASE_URL!);
const app = createApp({ ...asApp(sql), rootHost: ROOT });
const P = "t-oauth-";
let co: Awaited<ReturnType<typeof freshCompany>>;
let host: string;
const REDIRECT = "https://claude.ai/api/mcp/auth_callback";

beforeAll(async () => {
  await resetAuth(sql, P);
  co = await freshCompany(sql, P);
  host = hostOf(co.address);
});
afterAll(() => sql.end());

const pkce = () => {
  const verifier = randomBytes(32).toString("base64url");
  return { verifier, challenge: createHash("sha256").update(verifier).digest("base64url") };
};
const json = async (path: string, body: unknown) => app.request(path, { method: "POST", headers: { host, "content-type": "application/json" }, body: JSON.stringify(body) });
const form = async (path: string, body: Record<string, string>) => app.request(path, { method: "POST", headers: { host, "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(body) });
async function register(name = "Claude") {
  const res = await json("/oauth/register", { client_name: name, redirect_uris: [REDIRECT] });
  expect(res.status).toBe(201);
  return ((await res.json()) as { client_id: string }).client_id;
}
const askQuery = (client: string, challenge: string, extra: Record<string, string> = {}) =>
  new URLSearchParams({ response_type: "code", client_id: client, redirect_uri: REDIRECT, code_challenge: challenge, code_challenge_method: "S256", state: "s-123", ...extra });

async function allowed(b: Browser, client: string, challenge: string) {
  const r = await b.go(host, "/oauth/authorize", { ...Object.fromEntries(askQuery(client, challenge)), decision: "allow" }, { origin: `http://${host}` });
  expect(r.status).toBe(303);
  const back = new URL(r.location!);
  expect(back.origin + back.pathname).toBe(REDIRECT);
  expect(back.searchParams.get("state")).toBe("s-123");
  return back.searchParams.get("code")!;
}

describe("signing in an app to a company's MCP", () => {
  it("says where to sign in, from /mcp's 401 and the two well-known addresses", async () => {
    const mcp = await app.request("/mcp", { method: "POST", headers: { host, "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize" }) });
    expect(mcp.status).toBe(401);
    expect(mcp.headers.get("www-authenticate")).toContain(`resource_metadata="http://${host}/.well-known/oauth-protected-resource"`);
    const res = (await (await app.request("/.well-known/oauth-protected-resource", { headers: { host } })).json()) as { resource: string; authorization_servers: string[] };
    expect(res).toMatchObject({ resource: `http://${host}/mcp`, authorization_servers: [`http://${host}`] });
    const meta = (await (await app.request("/.well-known/oauth-authorization-server", { headers: { host, "x-forwarded-proto": "https" } })).json()) as Record<string, unknown>;
    expect(meta).toMatchObject({ issuer: `https://${host}`, token_endpoint: `https://${host}/oauth/token`, code_challenge_methods_supported: ["S256"] });
  });

  it("registers only redirect addresses that are https, or http back to this machine", async () => {
    expect(allowedRedirect(REDIRECT)).toBe(true);
    expect(allowedRedirect("http://localhost:6274/callback")).toBe(true);
    expect(allowedRedirect("http://evil.example/cb")).toBe(false);
    expect(allowedRedirect("javascript:alert(1)")).toBe(false);
    expect((await json("/oauth/register", { client_name: "X", redirect_uris: ["http://evil.example/cb"] })).status).toBe(400);
  });

  it("sends a signed-out admin to sign in and straight back, then asks them to allow it", async () => {
    const client = await register();
    const { challenge } = pkce();
    const b = new Browser(app);
    const first = await b.go(host, `/oauth/authorize?${askQuery(client, challenge)}`);
    expect(first.location).toBe("/login");
    const signed = await b.signIn(co.address, co.email);
    expect(signed.location).toBe(`/oauth/authorize?${askQuery(client, challenge)}`);
    const page = await b.go(host, signed.location!);
    expect(page.status).toBe(200);
    expect(page.html).toContain("Connect Claude");
    expect(page.html).toContain("Settings › MCP");
  });

  it("trades the code once, with its verifier, for a key /mcp takes; a cancel sends access_denied back", async () => {
    const client = await register();
    const b = new Browser(app);
    await b.signIn(co.address, co.email);

    const cancel = await b.go(host, "/oauth/authorize", { ...Object.fromEntries(askQuery(client, pkce().challenge)), decision: "deny" }, { origin: `http://${host}` });
    expect(new URL(cancel.location!).searchParams.get("error")).toBe("access_denied");

    const wrong = pkce();
    const burnt = await allowed(b, client, wrong.challenge);
    const bad = await form("/oauth/token", { grant_type: "authorization_code", code: burnt, redirect_uri: REDIRECT, client_id: client, code_verifier: pkce().verifier });
    expect(bad.status).toBe(400);
    expect(((await bad.json()) as { error: string }).error).toBe("invalid_grant");

    const good = pkce();
    const code = await allowed(b, client, good.challenge);
    const trade = { grant_type: "authorization_code", code, redirect_uri: REDIRECT, client_id: client, code_verifier: good.verifier };
    const res = await form("/oauth/token", trade);
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    const { access_token, token_type } = (await res.json()) as { access_token: string; token_type: string };
    expect(token_type).toBe("Bearer");
    expect((await form("/oauth/token", trade)).status).toBe(400);

    const mcp = await app.request("/mcp", { method: "POST", headers: { host, "content-type": "application/json", authorization: `Bearer ${access_token}` }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18" } }) });
    expect(mcp.status).toBe(200);
    // An agent like any other: the admin's, named after the app, revoked in Settings › MCP.
    expect((await listAgents(sql, co.address, co.personId)).map((a) => a.name)).toContain("Claude");
    const [e] = await sql.unsafe(`select event, agent from ${schemaFor(co.address)}.events where event = 'agent.connected'`);
    expect(e).toMatchObject({ agent: "Claude" });
  });

  it("refuses an address the app didn't register, and anyone but an admin", async () => {
    const client = await register();
    const b = new Browser(app);
    await b.signIn(co.address, co.email);
    const odd = await b.go(host, `/oauth/authorize?${askQuery(client, pkce().challenge, { redirect_uri: "https://evil.example/cb" })}`);
    expect(odd.status).toBe(400);
    expect(odd.location).toBeNull();

    const s = schemaFor(co.address);
    await sql.unsafe(`insert into ${s}.people (name, email) values ('Priya Nair', $1)`, [`priya@${co.address}.dev`]);
    const priya = new Browser(app, "10.20.0.9");
    await priya.signIn(co.address, `priya@${co.address}.dev`);
    const page = await priya.go(host, `/oauth/authorize?${askQuery(client, pkce().challenge)}`);
    expect(page.status).toBe(403);
    expect(page.html).toContain("Only an admin");
  });
});
