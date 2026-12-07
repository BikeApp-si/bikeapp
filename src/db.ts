// Freewheel's Postgres connection. Dates come back as they are stored (YYYY-MM-DD text), never as a Date that a time
// zone could move by a day; big numbers (money in cents) as numbers.
import postgres from "postgres";

export function connect(url: string, extra: { idle_timeout?: number } = {}) {
  return postgres(url, {
    ...extra,
    onnotice: () => {},
    types: {
      date: { to: 1082, from: [1082], serialize: (x: string) => x, parse: (x: string) => x },
      bigint: { to: 20, from: [20], serialize: (x: number) => String(x), parse: (x: string) => Number(x) },
    },
  });
}
