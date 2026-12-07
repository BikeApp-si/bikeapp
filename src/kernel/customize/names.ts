// New ids from names, from Bike 1's plans/names.ts. Ids are stable once given: a column keeps its id when it is
// renamed later.

// "Value a year" → "value_a_year", made unique among `taken`.
export function newId(name: string, taken: Set<string>): string {
  const base =
    name
      .toLowerCase()
      .normalize("NFKD")
      .replace(/[^a-z0-9]+/g, "_")
      .replace(/^_+|_+$/g, "")
      .slice(0, 36) || "x";
  let id = base;
  for (let n = 2; taken.has(id); n++) id = `${base}_${n}`;
  taken.add(id);
  return id;
}
