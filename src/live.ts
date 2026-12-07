// Live updates (F7): every change set, once committed, is announced by Postgres (write.ts › announce) on the channel
// bike_changes, with the company and the sheets it changed. Each Freewheel process listens once and passes it on to
// the open pages of that company (server-sent events, from F8's sessions), which read the rows again with their own
// person's access. Nothing about the values travels this way.
import type postgres from "postgres";

export type Changed = { company: string; changeSet: string; sheets: string[] };
type Listener = (c: Changed) => void;

export class Live {
  private readonly listeners = new Map<string, Set<Listener>>();
  private stop: (() => Promise<void>) | null = null;

  constructor(private readonly sql: postgres.Sql) {}

  async start(): Promise<void> {
    if (this.stop) return;
    const { unlisten } = await this.sql.listen("bike_changes", (payload) => {
      let c: Changed;
      try {
        c = JSON.parse(payload) as Changed;
      } catch {
        return;
      }
      for (const fn of this.listeners.get(c.company) ?? []) fn(c);
    });
    this.stop = unlisten;
  }

  // Hears one company's changes until the returned function is called.
  on(company: string, fn: Listener): () => void {
    let set = this.listeners.get(company);
    if (!set) this.listeners.set(company, (set = new Set()));
    set.add(fn);
    return () => {
      set.delete(fn);
      if (!set.size) this.listeners.delete(company);
    };
  }

  async close(): Promise<void> {
    await this.stop?.();
    this.stop = null;
  }
}
