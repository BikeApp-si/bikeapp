// Names as people and the AI write them: matched without regard to case or spacing.
export const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, " ");
export const byName = <T extends { name: string }>(list: readonly T[] | undefined, n: string | null | undefined): T | undefined =>
  n == null ? undefined : list?.find((x) => norm(x.name) === norm(n));
