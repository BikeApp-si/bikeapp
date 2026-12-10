// Bike's MCP server at https://<company>.bikeapp.si/mcp (F6). The address picks the company, as everywhere; the
// bearer key picks the agent, and must belong to that company. Nothing the request body says picks either.
import type { Context } from "hono";
import type postgres from "postgres";
import { agentForKey, countCall } from "../kernel/agents.ts";
import { schemaFor } from "../tables/apply.ts";
import { handle } from "./protocol.ts";
import { TOOLS } from "./tools.ts";

const READS = new Set(TOOLS.filter((t) => t.annotations?.readOnlyHint).map((t) => t.name));
const counts = (body: unknown) => {
  const m = body as { method?: unknown; params?: { name?: unknown } } | null;
  return m?.method === "tools/call" && !READS.has(String(m.params?.name));
};
import { originOf, resourceMetadataUrl } from "./oauth.tsx";
import { askingAs, inCompany, SYSTEM } from "../tenancy.ts";
import { onlyCompany } from "../kernel/directory.ts";
import { singleMode } from "../web/host.ts";

const rpcError = (c: Context, status: 401 | 403 | 429, message: string, headers: Record<string, string> = {}) => {
  for (const [k, v] of Object.entries(headers)) c.header(k, v);
  return c.json({ jsonrpc: "2.0", id: null, error: { code: -32000, message } }, status);
};

// The company an address names: "acme.bikeapp.si" on the root host "bikeapp.si" is acme. Port aside.
export function companyOf(host: string | null | undefined, root: string): string | null {
  const name = (host ?? "").toLowerCase().replace(/:\d+$/, "");
  const base = root.toLowerCase().replace(/:\d+$/, "");
  if (!name.endsWith(`.${base}`)) return null;
  const sub = name.slice(0, -(base.length + 1));
  return /^[a-z0-9-]{1,40}$/.test(sub) ? sub : null;
}

async function exists(sql: postgres.Sql, company: string): Promise<boolean> {
  const [r] = await sql.unsafe<{ t: string | null }[]>(`select to_regclass($1) as t`, [`${schemaFor(company)}.agents`]);
  return !!r?.t;
}

export function mcpRoute(sql: postgres.Sql, opts: { rootHost: string; read?: postgres.Sql; now?: () => Date }) {
  return async (c: Context) => {
    const host = c.req.header("host");
    // On a company's own server, its one company at any address (web/host.ts).
    const company = singleMode() ? await onlyCompany(sql) : companyOf(host, opts.rootHost);
    if (!company) return c.body(null, 404);
    // Everything the call does is for this company, as its agent's person once the key names them (tenancy.ts).
    return inCompany(company, SYSTEM, () => answer(c, company));
  };

  async function answer(c: Context, company: string) {
    const host = c.req.header("host");
    if (!(await exists(sql, company))) return c.body(null, 404);
    // A browser page on another site can't call it with someone's key (DNS rebinding): only no Origin, or this host's.
    const origin = c.req.header("origin");
    if (origin && URL.parse(origin)?.host !== host) return rpcError(c, 403, "Not from this address.");

    const key = c.req.header("authorization")?.match(/^Bearer\s+(\S+)$/i)?.[1];
    const agent = await agentForKey(sql, company, key);
    // An app that signs in (mcp/oauth.tsx) reads where to from here.
    if (!agent) return rpcError(c, 401, "This needs an agent's key for this company, from Bike's Settings.", { "WWW-Authenticate": `Bearer realm="Bike", resource_metadata="${resourceMetadataUrl(originOf(c as never))}"` });
    askingAs(agent.person);
    const now = opts.now?.() ?? new Date();

    let body: unknown;
    try {
      body = await c.req.json();
    } catch {
      return c.json({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "The request isn't JSON." } }, 400);
    }
    // The hourly limit counts what changes something or asks Bike's AI; reads and the handshake don't count (Dec 10:
    // an agent's morning routine reads a hundred times).
    if (counts(body)) {
      const counted = await countCall(sql, company, agent.id, now);
      if (!counted.ok) return rpcError(c, 429, `Too many calls. Try again in ${counted.retryInMinutes} minutes.`, { "Retry-After": String(counted.retryInMinutes * 60) });
    }
    const answer = await handle(body, { sql, company, agent, ...(opts.read ? { read: opts.read } : {}), ...(opts.now ? { now: opts.now } : {}) });
    return answer ? c.json(answer) : c.body(null, 202);
  }
}
