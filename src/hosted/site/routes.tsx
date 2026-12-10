// bikeapp.si's pages on the root address (F17): the home page, the site's other pages, and the few files they load
// (Geist, the screenshots, the preview image), read once and kept in memory. Hosted only.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { RouteDef } from "../../web/routes.ts";
import { appsRoutes } from "./apps.tsx";
import { contactRoutes } from "./contact.tsx";
import { docsRoutes } from "./docs.tsx";
import { featuresRoutes } from "./features.tsx";
import { galleryPageRoutes } from "./gallery.tsx";
import { HomePage } from "./home.tsx";
import { howItWorksRoutes } from "./how-it-works.tsx";
import { legalRoutes } from "./legal.tsx";
import { metaRoutes } from "./meta.tsx";
import { minimumAiRoutes } from "./minimum-ai.tsx";
import { performanceRoutes } from "./performance.tsx";
import { pricingRoutes } from "./pricing.tsx";
import { securityRoutes } from "./security.tsx";
import { whyBikeRoutes } from "./why-bike.tsx";
import { topicRoutes } from "./topic.tsx";
import { resourceRoutes } from "./resources.tsx";
import { videosRoutes } from "./videos.tsx";
import { blogRoutes } from "./blog.tsx";
import { requestMeta } from "../../web/request.ts";
import { countVisit } from "../visits.ts";
import { rememberSource } from "../source.ts";

const TYPES: Record<string, string> = { woff2: "font/woff2", png: "image/png", jpg: "image/jpeg", svg: "image/svg+xml", ico: "image/x-icon", mp4: "video/mp4", vtt: "text/vtt; charset=utf-8" };
const cache = new Map<string, Uint8Array | null>();

// A file in site/files by its name; nothing outside it, and nothing but plain names.
export function siteFile(name: string): { body: Uint8Array; type: string } | null {
  const ext = /^[A-Za-z0-9-]+\.([a-z0-9]+)$/.exec(name)?.[1];
  const type = ext ? TYPES[ext] : undefined;
  if (!type) return null;
  if (!cache.has(name)) {
    try {
      cache.set(name, readFileSync(fileURLToPath(new URL(`./files/${name}`, import.meta.url))));
    } catch {
      cache.set(name, null);
    }
  }
  const body = cache.get(name);
  return body ? { body, type } : null;
}

const pages: RouteDef[] = [
  { method: "get", path: "/", access: "root", handle: (c) => c.html(<HomePage />) },
  {
    method: "get",
    path: "/site/:file",
    access: "root",
    handle: (c) => {
      const f = siteFile(c.req.param("file") ?? "");
      if (!f) return c.body(null, 404);
      const headers = { "Content-Type": f.type, "Cache-Control": "public, max-age=86400", "Accept-Ranges": "bytes" };
      // A part of the file when asked (a video's player seeks with these; Safari plays nothing without them).
      const range = /^bytes=(\d*)-(\d*)$/.exec(c.req.header("range") ?? "");
      if (range && (range[1] || range[2])) {
        const size = f.body.length;
        const start = range[1] ? Number(range[1]) : Math.max(0, size - Number(range[2]));
        const end = range[1] && range[2] ? Math.min(Number(range[2]), size - 1) : size - 1;
        if (start > end || start >= size) return c.body(null, 416, { "Content-Range": `bytes */${size}` });
        return c.body(f.body.subarray(start, end + 1) as Uint8Array<ArrayBuffer>, 206, { ...headers, "Content-Range": `bytes ${start}-${end}/${size}` });
      }
      return c.body(f.body as Uint8Array<ArrayBuffer>, 200, headers);
    },
  },
  ...pricingRoutes,
  ...metaRoutes,
  ...galleryPageRoutes,
  ...appsRoutes,
  ...legalRoutes,
  ...securityRoutes,
  ...contactRoutes,
  ...docsRoutes,
  ...howItWorksRoutes,
  ...whyBikeRoutes,
  ...featuresRoutes,
  ...performanceRoutes,
  ...minimumAiRoutes,
  ...topicRoutes,
  ...resourceRoutes,
  ...videosRoutes,
  ...blogRoutes,
];

// Every page of the site counts its visits (visits.ts), after it is drawn and without waiting: files and small text
// files don't count, and a count that fails never stops the page. Each page also remembers where a visitor first came
// from (source.ts).
export const siteRoutes: RouteDef[] = pages.map((r) =>
  r.method !== "get" || r.path.includes(".") || r.path.startsWith("/site/")
    ? r
    : {
        ...r,
        handle: async (c, d) => {
          rememberSource(c, d);
          const res = await r.handle(c, d);
          if (res.status === 200 && (res.headers.get("content-type") ?? "").startsWith("text/html")) {
            const m = requestMeta(c);
            void countVisit(d.sql, { path: c.req.path, ip: m.ip, userAgent: m.userAgent, now: d.now() }).catch(() => {});
          }
          return res;
        },
      },
);
