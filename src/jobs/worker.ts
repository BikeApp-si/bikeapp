// The jobs in the same process as the pages: every company's hourly tick (rules, repeats, the morning and Monday
// emails, scheduled reports) and the outbox every minute. Both are safe to run twice, so a restart or a second process
// does no harm. Without a mail relay the outbox waits: nothing is lost, it goes once one is set.
import type postgres from "postgres";
import { renderMail } from "../mail/render.ts";
import { mailRelay, send } from "../mail/send.ts";
import { sendOutbox, tick } from "./tick.ts";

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
    } finally {
      busy = false;
    }
  };
  void run();
  const timer = setInterval(run, MINUTE);
  timer.unref();
  return () => clearInterval(timer);
}
