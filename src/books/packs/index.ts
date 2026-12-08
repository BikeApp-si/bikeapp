// The country packs this Bike ships, by id. A company's books keep the pack and version they started on.
import { Pack } from "./format.ts";
import { EVERYWHERE } from "./everywhere.ts";
import { INDIA } from "./india.ts";
import { USA } from "./usa.ts";

export const PACKS: Record<string, Pack> = Object.fromEntries([INDIA, USA, EVERYWHERE].map((p) => [p.id, Pack.parse(p)]));

export function packOf(id: string): Pack {
  const p = PACKS[id];
  if (!p) throw new Error(`No country pack called ${id}`);
  return p;
}

// The pack a company's books start on: its country's, else Everywhere.
export function packForCountry(country: string | null | undefined): Pack {
  return Object.values(PACKS).find((p) => p.country && p.country === country) ?? packOf("everywhere");
}
