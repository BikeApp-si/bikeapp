// Fernwood's six apps as Bike 1's seed saves them (test/fernwood-seed.json, taken from Bike 1's seed files through its
// app file check), and the names of its people, for tests that read the apps without a database.
import { readFileSync } from "node:fs";
import path from "node:path";
import type { CapabilityFile } from "../src/appfile/file.ts";

type Seed = { people: Record<string, string>; apps: { id: string; file: CapabilityFile }[] };
const seed = JSON.parse(readFileSync(path.join(import.meta.dirname, "fernwood-seed.json"), "utf8")) as Seed;

// Every app's current file by its id, in the order the seed adds them.
export const fernwoodFiles = (): Map<string, CapabilityFile> => new Map(seed.apps.map((a) => [a.id, structuredClone(a.file)]));

// Each person's name by id.
export const fernwoodNames = (): Map<string, string> => new Map(Object.entries(seed.people));
export const fernwoodPerson = (name: string): string => {
  const id = Object.entries(seed.people).find(([, n]) => n === name)?.[0];
  if (!id) throw new Error(`No ${name} at Fernwood`);
  return id;
};
