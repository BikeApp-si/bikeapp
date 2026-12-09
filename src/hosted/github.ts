// The open Bike on GitHub (O5b): where the site links, and its star count for the GitHub badge.
export const REPO_URL = "https://github.com/BikeApp-si/bikeapp";
export const REPO_API = "https://api.github.com/repos/BikeApp-si/bikeapp";

// The repo's stars, or null when GitHub can't be reached or answers oddly.
export async function repoStars(get: typeof fetch = fetch): Promise<number | null> {
  try {
    const res = await get(REPO_API, { headers: { "User-Agent": "bikeapp.si", Accept: "application/vnd.github+json" }, signal: AbortSignal.timeout(5_000) });
    if (!res.ok) return null;
    const stars = ((await res.json()) as { stargazers_count?: unknown }).stargazers_count;
    return typeof stars === "number" && Number.isFinite(stars) ? stars : null;
  } catch {
    return null;
  }
}

// 1234 → "1.2k", as GitHub writes it.
export const starsText = (n: number) => (n >= 1000 ? `${(n / 1000).toFixed(n >= 10_000 ? 0 : 1).replace(/\.0$/, "")}k` : String(n));

// The stars as last asked, kept an hour (Bike 1 had Next's fetch cache do this), so GitHub is asked at most once an
// hour by the server and never by a visitor's browser.
const HOUR = 3_600_000;
let kept: { stars: number | null; at: number } | null = null;

export async function cachedStars(get: typeof fetch = fetch, now: () => number = Date.now): Promise<number | null> {
  if (kept && now() - kept.at < HOUR) return kept.stars;
  kept = { stars: await repoStars(get), at: now() };
  return kept.stars;
}

// For drawing a page: the stars as last asked, never waiting on GitHub; a stale count is asked for again in the
// background. Only in production, so tests and development never call GitHub.
export function starsNow(production = process.env.NODE_ENV === "production"): number | null {
  if (production && (!kept || Date.now() - kept.at >= HOUR)) void cachedStars();
  return kept?.stars ?? null;
}
