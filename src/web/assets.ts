// The few files pages load: the stylesheet built by `pnpm css`, HTMX, Alpine, the feature scripts and the icon.
// Read once and kept in memory; nothing else is served from disk.
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import type { Context } from "hono";
import { BIKE_B } from "./kit.tsx";

const require = createRequire(import.meta.url);
const here = (p: string) => fileURLToPath(new URL(p, import.meta.url));

const FILES: Record<string, { path: () => string; type: string }> = {
  "app.css": { path: () => here("../../dist/app.css"), type: "text/css" },
  "htmx.min.js": { path: () => require.resolve("htmx.org/dist/htmx.min.js"), type: "text/javascript" },
  "alpine.min.js": { path: () => require.resolve("alpinejs/dist/cdn.min.js"), type: "text/javascript" },
  "code-boxes.js": { path: () => here("./scripts/code-boxes.js"), type: "text/javascript" },
  "live.js": { path: () => here("./scripts/live.js"), type: "text/javascript" },
  "commands.js": { path: () => here("./scripts/commands.js"), type: "text/javascript" },
  "sidebar.js": { path: () => here("./scripts/sidebar.js"), type: "text/javascript" },
  "table-keys.js": { path: () => here("./scripts/table-keys.js"), type: "text/javascript" },
  "board.js": { path: () => here("./scripts/board.js"), type: "text/javascript" },
  "table-pages.js": { path: () => here("./scripts/table-pages.js"), type: "text/javascript" },
  "inputs.js": { path: () => here("./scripts/inputs.js"), type: "text/javascript" },
};

const FAVICON = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-28 -28 216 216"><rect x="-28" y="-28" width="216" height="216" rx="54" fill="#1E90FF"/><path fill="#FFFFFF" fill-rule="evenodd" d="${BIKE_B}"/></svg>`;

const cache = new Map<string, string | null>();
function read(name: string): string | null {
  if (!cache.has(name)) {
    const f = FILES[name];
    try {
      cache.set(name, f ? readFileSync(f.path(), "utf8") : null);
    } catch {
      cache.set(name, null);
    }
  }
  return cache.get(name)!;
}

export function serveAsset(c: Context) {
  const name = c.req.param("file") ?? "";
  if (name === "favicon.svg") return c.body(FAVICON, 200, { "Content-Type": "image/svg+xml", "Cache-Control": "public, max-age=86400" });
  const body = read(name);
  if (body === null) return c.body(null, 404);
  return c.body(body, 200, { "Content-Type": `${FILES[name]!.type}; charset=utf-8`, "Cache-Control": "public, max-age=300" });
}
