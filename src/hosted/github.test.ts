import { describe, expect, it } from "vitest";
import { REPO_API, repoStars, starsText } from "./github.ts";

// The header's GitHub badge (O5b): the open Bike's stars, or none when GitHub can't say.
describe("the repo's stars", () => {
  it("come from GitHub, asked as bikeapp.si", async () => {
    const asked: string[] = [];
    const get = (async (url: string, init?: RequestInit) => {
      asked.push(`${url} ${new Headers(init?.headers).get("user-agent")}`);
      return Response.json({ stargazers_count: 1234 });
    }) as unknown as typeof fetch;
    expect(await repoStars(get)).toBe(1234);
    expect(asked).toEqual([`${REPO_API} bikeapp.si`]);
  });

  it("are none when GitHub is down, refuses or answers oddly", async () => {
    expect(await repoStars((async () => Promise.reject(new TypeError("fetch failed"))) as typeof fetch)).toBeNull();
    expect(await repoStars((async () => new Response("", { status: 403 })) as typeof fetch)).toBeNull();
    expect(await repoStars((async () => Response.json({ message: "rate limited" })) as typeof fetch)).toBeNull();
  });

  it("are written as GitHub writes them", () => {
    expect([starsText(7), starsText(999), starsText(1000), starsText(1234), starsText(12_345)]).toEqual(["7", "999", "1k", "1.2k", "12k"]);
  });
});
