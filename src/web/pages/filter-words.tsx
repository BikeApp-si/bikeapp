// Filters in plain words on the Data tab (Bike 1's filterWords action, 0.4 M21): what the person typed in the Filter
// menu becomes the sheet's filters (filters/words.ts), added to the ones the table has, a column given again replacing
// its earlier filter. What couldn't be used comes back in plain words (said), and the menu opens with it. Nothing is
// saved: the filters travel in the address, as the Filter menu's own do.
import { KernelError } from "../../kernel/company.ts";
import { filterWordsInput } from "../../kernel/filter-words.ts";
import type { Filter } from "../../kernel/query.ts";
import { asPerson } from "../../kernel/reads.ts";
import { wordsToFilters } from "../../filters/words.ts";
import { company, person, type Ctx, type RouteDef } from "../routes.ts";
import { queryFrom, queryString } from "./sheet-state.ts";

// What the Filter menu shows under the words box after a request: the address carries it.
export const saidOf = (c: Ctx): string[] => {
  try {
    const list = JSON.parse(c.req.query("said") ?? "[]") as unknown;
    return Array.isArray(list) ? list.filter((s): s is string => typeof s === "string").slice(0, 5) : [];
  } catch {
    return [];
  }
};

export const filterWordsRoutes: RouteDef[] = [
  {
    method: "get",
    path: "/a/:app/filter-words",
    access: "person",
    partOf: "/a/:app",
    handle: async (c, d) => {
      const key = c.req.param("app")!;
      const co = company(c);
      const who = person(c).id;
      const state = queryFrom(c.req.queries());
      const before = state.filters ?? [];
      const sheet = state.sheet ?? "";
      const back = (filters: Filter[], said: string[]) =>
        c.redirect(`/a/${key}?${queryString({ ...state, sheet, filters }, said.length ? { said: JSON.stringify(said) } : {})}`, 303);
      let said: string[];
      try {
        const { prep, app } = await asPerson(d.sql, co.address, who, d.now(), async (call) => ({
          prep: await filterWordsInput(call, key, sheet, c.req.query("words") ?? ""),
          app: call.setup.apps.find((a) => a.key === key)?.id ?? null,
        }));
        const out = await wordsToFilters(prep, { sql: d.sql, company: co.address, person: who, app, now: d.now });
        if (out.ok) return back([...before.filter((f) => !out.filters.some((a) => a.column === f.column)), ...out.filters], out.couldNot);
        said = [out.error];
      } catch (e) {
        if (!(e instanceof KernelError)) throw e;
        said = [e.message];
      }
      return back(before, said);
    },
  },
];
