// Which kind of host a request came to. The host only picks the workspace; the session must match it.
export type HostKind = { kind: "root" } | { kind: "workspace"; subdomain: string } | { kind: "unknown" };

export function rootHost(): string {
  return (process.env.ROOT_HOST ?? "localhost:3200").toLowerCase();
}

export function parseHost(host: string | null | undefined, root = rootHost()): HostKind {
  const h = (host ?? "").toLowerCase();
  if (h === root || h === `www.${root}`) return { kind: "root" };
  if (h.endsWith(`.${root}`)) {
    const sub = h.slice(0, -root.length - 1);
    if (/^[a-z0-9-]{1,63}$/.test(sub)) return { kind: "workspace", subdomain: sub };
  }
  return { kind: "unknown" };
}

// BIKE_MODE=single: the Bike a company runs on its own server, one company at INSTANCE_URL (https://bike.example.com).
// Every address that reaches it is that company's; there are no subdomains and no root address.
export const singleMode = (env: Record<string, string | undefined> = process.env) => env.BIKE_MODE === "single";

export function instanceUrl(env: Record<string, string | undefined> = process.env): string {
  const url = URL.parse(env.INSTANCE_URL ?? "");
  if (!url || !/^https?:$/.test(url.protocol)) throw new Error("Set INSTANCE_URL to Bike's address, such as https://bike.example.com.");
  return url.origin;
}

export function workspaceUrl(subdomain: string, path = "/"): string {
  if (singleMode()) return `${instanceUrl()}${path}`;
  const root = rootHost();
  const scheme = root.startsWith("localhost") || root.includes(".localhost") ? "http" : "https";
  return `${scheme}://${subdomain}.${root}${path}`;
}

export function rootUrl(path = "/"): string {
  if (singleMode()) return `${instanceUrl()}${path}`;
  const root = rootHost();
  const scheme = root.startsWith("localhost") ? "http" : "https";
  return `${scheme}://${root}${path}`;
}

// The address as people read it: fernwood.bikeapp.si
export const PUBLIC_DOMAIN = "bikeapp.si";
