// Bike's B as the browser tab and bookmark icon (Bike 1's app/favicon.ico, icon.svg and apple-icon.png), on the root
// address and on every company's address; read once and kept in memory.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { RouteDef } from "./routes.ts";

const cache = new Map<string, Uint8Array>();
const read = (name: string) => {
  if (!cache.has(name)) cache.set(name, new Uint8Array(readFileSync(fileURLToPath(new URL(`./brand/${name}`, import.meta.url)))));
  return cache.get(name)!;
};

const ICONS: [string, string][] = [
  ["favicon.ico", "image/x-icon"],
  ["icon.svg", "image/svg+xml"],
  ["apple-icon.png", "image/png"],
];

export const brandRoutes: RouteDef[] = ICONS.flatMap(([name, type]) =>
  (["company", "root"] as const).map(
    (access): RouteDef => ({
      method: "get",
      path: `/${name}`,
      access,
      handle: (c) => c.body(read(name) as Uint8Array<ArrayBuffer>, 200, { "Content-Type": type, "Cache-Control": "public, max-age=86400" }),
    }),
  ),
);
