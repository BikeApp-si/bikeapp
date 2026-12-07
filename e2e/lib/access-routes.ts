// Prints every route Freewheel serves (the open Bike's, and the hosted service's when it is in this copy) as JSON, for
// access.spec.ts's "every route is in this file". Run with tsx; the hosted list is loaded by a path worked out at run
// time, as playwright.config.ts picks its server, so the open copy doesn't import a private file.
import { existsSync, writeFileSync } from "node:fs";
import path from "node:path";
import { openRoutes } from "../../src/app.tsx";
import type { RouteDef } from "../../src/web/routes.ts";

const hostedFile = path.join(import.meta.dirname, "../../src", "hosted", "web.tsx");
const hosted: RouteDef[] = existsSync(hostedFile) ? ((await import(hostedFile)) as { hostedRoutes: RouteDef[] }).hostedRoutes : [];
const list = [...openRoutes, ...hosted].map((r) => ({ method: r.method, path: r.path, access: r.access, partOf: r.partOf ?? null }));
// Into the file named, so nothing is cut off when the process ends (the jobs it loads keep it open otherwise).
writeFileSync(process.argv[2]!, JSON.stringify(list));
process.exit(0);
