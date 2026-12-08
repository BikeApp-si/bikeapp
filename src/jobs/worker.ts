// The jobs in the same process as the pages: every company's hourly tick (rules, repeats, the morning and Monday
// emails, scheduled reports), the outbox every minute, and the generic jobs (run.ts) as soon as one is queued, with a
// look every minute for any it missed. All are safe to run twice, so a restart or a second process does no harm.
// Without a mail relay the outbox waits: nothing is lost, it goes once one is set.
import type postgres from "postgres";
import { renderMail } from "../mail/render.ts";
import { mailRelay, send } from "../mail/send.ts";
import { JOBS_CHANNEL } from "./queue.ts";
import { runQueued } from "./run.ts";
import { failInterruptedJobs, runJobs, sendOutbox, tick } from "./tick.ts";

const MINUTE = 60_000;

export function startWorker(sql: postgres.Sql, now: () => Date = () => new Date()): () => void {
  let busy = false;
  let lastHour = -1;
  const run = async () => {
    if (busy) return;
    busy = true;
    try {
      const at = now();
      const hour = Math.floor(at.getTime() / (60 * MINUTE));
      if (hour !== lastHour) {
        lastHour = hour;
        await tick(sql, at).catch((e: Error) => console.error(`Tick: ${e.message}`));
      }
      if (mailRelay()) await sendOutbox(sql, async (m) => send(await renderMail(sql, m))).catch((e: Error) => console.error(`Outbox: ${e.message}`));
      await runJobs(sql).catch((e: Error) => console.error(`Jobs: ${e.message}`));
    } finally {
      busy = false;
    }
  };

  // A queued job wakes its company's runner once its transaction commits. One run per company at a time; a wake
  // while it runs makes it look again when it ends.
  const running = new Map<string, boolean>(); // company → woken again while running
  const wake = async (company: string) => {
    if (running.has(company)) return void running.set(company, true);
    running.set(company, false);
    try {
      do {
        running.set(company, false);
        await runQueued(sql, company).catch((e: Error) => console.error(`Jobs of ${company}: ${e.message}`));
      } while (running.get(company));
    } finally {
      running.delete(company);
    }
  };
  let unlisten: (() => Promise<void>) | null = null;
  let stopped = false;
  void (async () => {
    await failInterruptedJobs(sql).catch((e: Error) => console.error(`Jobs: ${e.message}`));
    const listening = await sql.listen(JOBS_CHANNEL, (company) => void wake(company)).catch((e: Error) => (console.error(`Jobs: ${e.message}`), null));
    if (listening && stopped) await listening.unlisten();
    else unlisten = listening?.unlisten ?? null;
    await run();
  })();

  const timer = setInterval(run, MINUTE);
  timer.unref();
  return () => {
    stopped = true;
    clearInterval(timer);
    void unlisten?.();
  };
}
