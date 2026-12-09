// Connecting an AI app to Bike by signing in (S5, Dec 8): OAuth 2.1 with PKCE, as MCP's authorization spec asks, so
// claude.ai and other apps that can't take a pasted key can still reach a company's /mcp. It ends where Settings › MCP
// ends: an agent for one person, with its own key. The key is the access token, so the agent is held to its person's
// access, its row limit and its calls an hour, waits on its person for a bigger change, is named on every change set,
// and an admin revokes it in Settings › MCP like any other. As with a key, only an admin may connect one, for
// themselves, and only once they click Allow on the company's own address.
import { createHash, randomBytes } from "node:crypto";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import type postgres from "postgres";
import { personForSession, SESSION_COOKIE } from "../auth/session.ts";
import { makeAgent } from "../kernel/agents.ts";
import { logEvent } from "../kernel/events.ts";
import { schemaFor } from "../tables/apply.ts";
import { q } from "../tables/ddl.ts";
import { AuthHeading, AuthPage, Document, LinkButton, Muted, PrimaryButton } from "../web/kit.tsx";
import { secureCookies } from "../web/request.ts";
import { company, type Ctx, type Deps, type RouteDef } from "../web/routes.ts";

// Where a person signing in to allow an app goes back to (signin.tsx reads it after the code).
export const AFTER_SIGN_IN = "bike_after_sign_in";
const CODE_TTL_MS = 10 * 60_000;
const MAX_NAME = 40;
const MAX_URIS = 5;
const MAX_REGISTRATIONS_AN_HOUR = 30;

const t = (co: string, table: string) => `${q(schemaFor(co))}.${table}`;
const sha256 = (s: string) => createHash("sha256").update(s).digest();
const hashHex = (s: string) => sha256(s).toString("hex");

// The address the request came to, as the app outside sees it (behind the proxy, https).
export function originOf(c: Ctx): string {
  const proto = c.req.header("x-forwarded-proto")?.split(",")[0]?.trim() || new URL(c.req.url).protocol.replace(":", "");
  return `${proto}://${c.req.header("host")}`;
}

// What /mcp says when no key comes with a call: where to read how to sign in (RFC 9728).
export const resourceMetadataUrl = (origin: string) => `${origin}/.well-known/oauth-protected-resource`;

// A redirect address an app may register: https, or http only back to this machine (a desktop app's own listener).
export function allowedRedirect(uri: string): boolean {
  const u = URL.parse(uri);
  if (!u || u.hash || uri.length > 500) return false;
  if (u.protocol === "https:") return true;
  return u.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(u.hostname);
}

const plainName = (s: unknown) =>
  String(s ?? "")
    .replace(/[\u0000-\u001f<>]/g, "")
    .trim()
    .replace(/\s+/g, " ")
    .slice(0, MAX_NAME) || "AI app";

type Client = { id: string; name: string; redirect_uris: string[] };
async function clientOf(sql: postgres.Sql, co: string, id: string | undefined): Promise<Client | null> {
  if (!id || !/^[A-Za-z0-9_-]{8,64}$/.test(id)) return null;
  const [r] = await sql.unsafe<Client[]>(`select id, name, redirect_uris from ${t(co, "oauth_clients")} where id = $1`, [id]);
  return r ?? null;
}

// The request to allow, as the app sent it; refused in words when it can't be trusted to send the answer back.
type Ask = { client: Client; redirectUri: string; challenge: string; state: string };
async function readAsk(sql: postgres.Sql, co: string, p: Record<string, string | undefined>): Promise<{ ask: Ask } | { problem: string } | { back: string }> {
  const client = await clientOf(sql, co, p.client_id);
  if (!client) return { problem: "This app isn’t registered with this company’s Bike. Start connecting again from the app." };
  const redirectUri = p.redirect_uri ?? "";
  if (!client.redirect_uris.includes(redirectUri)) return { problem: "This app asked to go back to an address it didn’t register. Start connecting again from the app." };
  const state = p.state ?? "";
  const fail = (error: string) => ({ back: withParams(redirectUri, { error, ...(state ? { state } : {}) }) });
  if (p.response_type !== "code") return fail("unsupported_response_type");
  if (p.code_challenge_method !== "S256" || !/^[A-Za-z0-9_-]{43,128}$/.test(p.code_challenge ?? "")) return fail("invalid_request");
  return { ask: { client, redirectUri, challenge: p.code_challenge!, state } };
}

function withParams(uri: string, params: Record<string, string>): string {
  const u = new URL(uri);
  for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v);
  return u.toString();
}

const noStore = (c: Ctx) => c.header("cache-control", "no-store");
const oauthError = (c: Ctx, error: string, description: string, status: 400 | 401 = 400) => {
  noStore(c);
  return c.json({ error, error_description: description }, status);
};

function Problem({ text }: { text: string }) {
  return (
    <Document title="Connect an app · Bike">
      <AuthPage width={420}>
        <AuthHeading title="Can’t connect this app">{text}</AuthHeading>
      </AuthPage>
    </Document>
  );
}

// The page an admin allows an app on: who it works as, what it may do, and how to stop it.
function AllowPage({ ask, companyName, personName }: { ask: Ask; companyName: string; personName: string }) {
  const hidden = { client_id: ask.client.id, redirect_uri: ask.redirectUri, code_challenge: ask.challenge, code_challenge_method: "S256", response_type: "code", state: ask.state };
  return (
    <Document title={`Connect ${ask.client.name} · ${companyName}`}>
      <AuthPage width={420}>
        <AuthHeading title={`Connect ${ask.client.name}`}>
          {ask.client.name} wants to work in {companyName}’s Bike as you, {personName}.
        </AuthHeading>
        <ul class="m-0 flex list-disc flex-col gap-1.5 pl-5 text-[15px] leading-normal text-[#314158]">
          <li>It sees and does only what you may.</li>
          <li>A delete, or more rows than its limit, waits for you in your Inbox.</li>
          <li>Every change it makes is in the Audit log with its name.</li>
          <li>Stop it any time in Settings › MCP.</li>
        </ul>
        <form method="post" action="/oauth/authorize" class="flex flex-col items-center gap-3">
          {Object.entries(hidden).map(([k, v]) => (
            <input type="hidden" name={k} value={v} />
          ))}
          <PrimaryButton name="decision" value="allow">
            Allow
          </PrimaryButton>
          <LinkButton name="decision" value="deny">
            Cancel
          </LinkButton>
        </form>
        <Muted>Only allow apps you started connecting yourself.</Muted>
      </AuthPage>
    </Document>
  );
}

async function signedIn(c: Ctx, d: Deps) {
  return personForSession(d.sql, company(c).address, getCookie(c, SESSION_COOKIE), d.now());
}

export const oauthRoutes: RouteDef[] = [
  {
    // RFC 9728: /mcp is guarded by this company's own sign-in.
    method: "get",
    path: "/.well-known/oauth-protected-resource",
    access: "company",
    handle: (c) => {
      const origin = originOf(c);
      return c.json({ resource: `${origin}/mcp`, authorization_servers: [origin], bearer_methods_supported: ["header"], resource_name: `${company(c).name} on Bike` });
    },
  },
  {
    method: "get",
    path: "/.well-known/oauth-protected-resource/mcp",
    access: "company",
    handle: (c) => {
      const origin = originOf(c);
      return c.json({ resource: `${origin}/mcp`, authorization_servers: [origin], bearer_methods_supported: ["header"], resource_name: `${company(c).name} on Bike` });
    },
  },
  {
    // RFC 8414: how to sign in. Public apps only (no client secret), with PKCE.
    method: "get",
    path: "/.well-known/oauth-authorization-server",
    access: "company",
    handle: (c) => {
      const origin = originOf(c);
      return c.json({
        issuer: origin,
        authorization_endpoint: `${origin}/oauth/authorize`,
        token_endpoint: `${origin}/oauth/token`,
        registration_endpoint: `${origin}/oauth/register`,
        response_types_supported: ["code"],
        grant_types_supported: ["authorization_code"],
        code_challenge_methods_supported: ["S256"],
        token_endpoint_auth_methods_supported: ["none"],
      });
    },
  },
  {
    // RFC 7591: an app registers its name and where to send the answer. Registering gives it nothing by itself.
    method: "post",
    path: "/oauth/register",
    access: "company",
    handle: async (c, d) => {
      let body: Record<string, unknown>;
      try {
        body = (await c.req.json()) as Record<string, unknown>;
      } catch {
        return oauthError(c, "invalid_client_metadata", "The request isn’t JSON.");
      }
      const uris = Array.isArray(body.redirect_uris) ? body.redirect_uris.map(String) : [];
      if (!uris.length || uris.length > MAX_URIS || !uris.every(allowedRedirect)) return oauthError(c, "invalid_redirect_uri", "Each redirect address must be https, or http to this machine.");
      const name = plainName(body.client_name);
      const id = randomBytes(18).toString("base64url");
      const at = d.now();
      // Anyone may register, so a flood is cut off: registering is rare, once per app and person.
      const [n] = await d.sql.unsafe<{ n: number }[]>(`select count(*)::int as n from ${t(company(c).address, "oauth_clients")} where created_at > $1`, [new Date(at.getTime() - 3_600_000).toISOString()]);
      if ((n?.n ?? 0) >= MAX_REGISTRATIONS_AN_HOUR) return oauthError(c, "temporarily_unavailable", "Too many apps registered this hour. Try again later.");
      await d.sql.unsafe(`insert into ${t(company(c).address, "oauth_clients")} (id, name, redirect_uris, created_at) values ($1, $2, $3, $4)`, [id, name, uris as never, at.toISOString()]);
      noStore(c);
      return c.json(
        { client_id: id, client_id_issued_at: Math.floor(at.getTime() / 1000), client_name: name, redirect_uris: uris, grant_types: ["authorization_code"], response_types: ["code"], token_endpoint_auth_method: "none" },
        201,
      );
    },
  },
  {
    method: "get",
    path: "/oauth/authorize",
    access: "company",
    handle: async (c, d) => {
      const co = company(c);
      const read = await readAsk(d.sql, co.address, c.req.query());
      if ("problem" in read) return c.html(<Problem text={read.problem} />, 400);
      if ("back" in read) return c.redirect(read.back, 302);
      const who = await signedIn(c, d);
      if (!who) {
        // Signed in first, then straight back here.
        const url = new URL(c.req.url);
        setCookie(c, AFTER_SIGN_IN, url.pathname + url.search, { httpOnly: true, sameSite: "Lax", secure: secureCookies(d), path: "/", maxAge: 15 * 60 });
        return c.redirect("/login", 303);
      }
      deleteCookie(c, AFTER_SIGN_IN, { path: "/" });
      if (!who.admin) return c.html(<Problem text={`Only an admin can connect an app to ${co.name}’s Bike. Ask an admin to connect it.`} />, 403);
      return c.html(<AllowPage ask={read.ask} companyName={co.name} personName={who.name} />);
    },
  },
  {
    method: "post",
    path: "/oauth/authorize",
    access: "company",
    handle: async (c, d) => {
      const co = company(c);
      const form = (await c.req.parseBody()) as Record<string, string>;
      const read = await readAsk(d.sql, co.address, form);
      if ("problem" in read) return c.html(<Problem text={read.problem} />, 400);
      if ("back" in read) return c.redirect(read.back, 303);
      const who = await signedIn(c, d);
      if (!who) return c.redirect("/login", 303);
      if (!who.admin) return c.html(<Problem text={`Only an admin can connect an app to ${co.name}’s Bike. Ask an admin to connect it.`} />, 403);
      const { ask } = read;
      const state: Record<string, string> = ask.state ? { state: ask.state } : {};
      if (form.decision !== "allow") return c.redirect(withParams(ask.redirectUri, { error: "access_denied", ...state }), 303);
      const code = randomBytes(32).toString("base64url");
      const now = d.now();
      await d.sql.unsafe(
        `insert into ${t(co.address, "oauth_codes")} (code_hash, client, person, redirect_uri, challenge, expires_at, created_at) values ($1, $2, $3, $4, $5, $6, $7)`,
        [hashHex(code), ask.client.id, who.id, ask.redirectUri, ask.challenge, new Date(now.getTime() + CODE_TTL_MS).toISOString(), now.toISOString()],
      );
      return c.redirect(withParams(ask.redirectUri, { code, ...state, iss: originOf(c) }), 303);
    },
  },
  {
    // The app trades the code, once, with the verifier only it holds, for the agent's key.
    method: "post",
    path: "/oauth/token",
    access: "company",
    handle: async (c, d) => {
      const co = company(c);
      const type = c.req.header("content-type") ?? "";
      const p = (type.includes("json") ? await c.req.json().catch(() => ({})) : await c.req.parseBody()) as Record<string, string>;
      if (p.grant_type !== "authorization_code") return oauthError(c, "unsupported_grant_type", "Only authorization_code.");
      const client = await clientOf(d.sql, co.address, p.client_id);
      if (!client) return oauthError(c, "invalid_client", "This app isn’t registered here.", 401);
      const now = d.now();
      // Used at most once, even if two trades race.
      const [row] = await d.sql.unsafe<{ client: string; person: string; redirect_uri: string; challenge: string; expires_at: Date }[]>(
        `update ${t(co.address, "oauth_codes")} set used_at = $2 where code_hash = $1 and used_at is null returning client, person, redirect_uri, challenge, expires_at`,
        [hashHex(String(p.code ?? "")), now.toISOString()],
      );
      if (!row || row.client !== client.id || row.redirect_uri !== p.redirect_uri || row.expires_at.getTime() <= now.getTime()) return oauthError(c, "invalid_grant", "This code is wrong, used or expired.");
      const verifier = String(p.code_verifier ?? "");
      if (!/^[A-Za-z0-9._~-]{43,128}$/.test(verifier) || sha256(verifier).toString("base64url") !== row.challenge) return oauthError(c, "invalid_grant", "The verifier doesn’t match.");
      const made = await makeAgent(d.sql, co.address, row.person, { name: client.name }, now);
      await logEvent(d.sql, co.address, { at: now, who: row.person, agent: client.name, event: "agent.connected", details: { name: client.name, hint: made.hint } });
      noStore(c);
      return c.json({ access_token: made.key, token_type: "Bearer", scope: "mcp" });
    },
  },
];
