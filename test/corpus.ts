// Bike 1's app files, kept as a fixed corpus (test/corpus/*.json): Fernwood's seven apps from Bike 1's database and
// the two gallery sets. Freewheel must read and compile every one of them unchanged.
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { capabilityFileSchema } from "../src/appfile/file.ts";
import type { App } from "../src/tables/compile.ts";

const DIR = path.join(import.meta.dirname, "corpus");
export type Company = { company: string; apps: (App & { version: number })[] };

export const corpus = (): Company[] =>
  readdirSync(DIR)
    .filter((f) => f.endsWith(".json"))
    .sort()
    .map((f) => JSON.parse(readFileSync(path.join(DIR, f), "utf8")) as Company);

// A gallery set names its people by slot ("@slot:principal") until it's added to a company; anything else must
// already be a valid app file.
export function parse(app: App): App {
  const placeholders = JSON.parse(JSON.stringify(app.file), (_k, v) => (typeof v === "string" && v.startsWith("@slot:") ? "00000000-0000-4000-8000-000000000000" : v));
  return { ...app, file: capabilityFileSchema.parse(placeholders) };
}
