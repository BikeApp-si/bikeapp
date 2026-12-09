import { z } from "zod";
import { draftQuery, toDraft, toQuery } from "../report/draft.ts";
import { querySchema } from "../report/schema.ts";

// A dashboard (G3): its tiles, each a report query in the kernel's own schema (never SQL, never a number), its title,
// kind and size. The AI proposes it from plain words; the kernel checks every query against the apps the admin can see
// and works out every number for each viewer with their own access.
//   kpi      one number (a measure of a query with no groups, or this month's row of a query grouped by month),
//            optionally set beside another (a column of the same query, or last month's row)
//   bar      groups compared; line: months, over time
//   table    a few rows of a sheet, filtered and sorted (a dashlet)
//   summary  a few sentences written from the numbers the kernel worked out, when a person clicks Refresh summary

export const TILE_KINDS = ["kpi", "bar", "line", "table", "summary"] as const;
// Of a four-column grid: small one column, medium two, large the whole row.
export const SIZES = ["small", "medium", "large"] as const;
export const LAST_MONTH = "Last month";
export const MAX_TILES = 12;
export const TABLE_ROWS = 10;

const series = z.array(z.object({ column: z.string().min(1), role: z.enum(["measure", "comparison", "target"]) })).max(4);

const tileFields = {
  kind: z.enum(TILE_KINDS),
  title: z.string().min(1).max(60),
  size: z.enum(SIZES),
  value: z.string().nullable(), // kpi: the column it shows
  compare: z.string().nullable(), // kpi: a column it is set beside, or "Last month"
  series, // bar and line: the columns drawn
};

export const tileSchema = z.object({ ...tileFields, query: querySchema.nullable() });
export const specSchema = z.object({ tiles: z.array(tileSchema).min(1).max(MAX_TILES) });
export type Tile = z.infer<typeof tileSchema>;
export type DashboardSpec = z.infer<typeof specSchema>;

// As the AI writes it: each query in the report writer's flat form, its expressions as JSON strings.
export const draftTile = z.object({ ...tileFields, query: draftQuery.nullable() });
export type DraftTile = z.infer<typeof draftTile>;

export function toSpec(tiles: DraftTile[]): { spec: DashboardSpec | null; problems: string[] } {
  const problems: string[] = [];
  const out: Tile[] = tiles.map((t) => {
    if (!t.query) return { ...t, query: null };
    const r = toQuery(t.query);
    problems.push(...r.problems.map((p) => `“${t.title}”: ${p}`));
    return { ...t, query: r.query };
  });
  const parsed = specSchema.safeParse({ tiles: out });
  if (!parsed.success) problems.push(...parsed.error.issues.map((i) => `${i.path.join(" › ")}: ${i.message}`));
  return { spec: problems.length ? null : parsed.data!, problems };
}

// The other way, for a dashboard the admin asks to change.
export const toDraftTiles = (spec: DashboardSpec): DraftTile[] => spec.tiles.map((t) => ({ ...t, query: t.query ? toDraft(t.query) : null }));
