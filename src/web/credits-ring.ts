// The AI credits ring in the sidebar's top block (Bike 1's P1, for admins): the open Bike has no credits, so it has
// no ring; the hosted service puts its count in place at start, so open code never imports hosted.
import type postgres from "postgres";

export type CreditsLeft = { left: number; total: number };
export type CreditsCount = (sql: postgres.Sql, company: string, now: Date) => Promise<CreditsLeft>;

let current: CreditsCount | null = null;
export const creditsCount = (): CreditsCount | null => current;
// null takes the ring away again.
export function useCreditsRing(count: CreditsCount | null) {
  current = count;
}
