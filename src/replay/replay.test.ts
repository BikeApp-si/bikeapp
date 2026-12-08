import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { connect } from "../db.ts";
import { replay, type Entry } from "./replay.ts";

// Bike 1's recorded writes (test/replays, made by its recorder from its kernel tests: REPLAY_RECORD=<folder> pnpm
// vitest run server/kernel) made again through Freewheel's one door. Every difference is fixed or listed in
// test/replays/differences.json with its reason; a listed one that no longer differs is taken off the list.

const sql = connect(process.env.FREEWHEEL_TEST_DATABASE_URL!);
afterAll(() => sql.end());
const DIR = new URL("../../test/replays/", import.meta.url).pathname;
const files = readdirSync(DIR).filter((f) => f.endsWith(".jsonl")).sort();
const listed = JSON.parse(readFileSync(join(DIR, "differences.json"), "utf8")) as Record<string, string>;

describe("the replay of Bike 1's writes", () => {
  it.each(files)("%s gives the same answers, or a listed difference", async (file) => {
    const entries = readFileSync(join(DIR, file), "utf8").trim().split("\n").map((l) => JSON.parse(l) as Entry);
    const r = await replay(sql, `replay-${file.slice(0, 8)}`, entries);
    const found = r.differences.map((d) => `${file} #${d.n}`);
    const unlisted = r.differences.filter((d) => !listed[`${file} #${d.n}`]).map((d) => `#${d.n} ${d.call}: ${d.why}`);
    expect(unlisted).toEqual([]);
    expect(Object.keys(listed).filter((k) => k.startsWith(`${file} `) && !found.includes(k))).toEqual([]);
  }, 30_000); // the longest recordings set up their company again at each change of apps
});
