// What email needs from the web (F13): the company's logo and Bike's mark by address, the page an answer's Undo opens
// (a link only shows it; the button undoes it, so a mail scanner opening links changes nothing), and the address
// Postmark posts replies to.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { Hono } from "hono";
import type postgres from "postgres";
import { titleOf } from "../../kernel/call.ts";
import { KernelError } from "../../kernel/company.ts";
import { asPerson } from "../../kernel/reads.ts";
import { fromColumns, appOf, sheetOf, tableOf } from "../../kernel/setup.ts";
import { companyLogo } from "../../kernel/settings.ts";
import { fromPostmark, NO_READER, takeReply, type Reader } from "../../kernel/replies.ts";
import { NO_EMAIL_READER, readEmailInAddress, takeEmailIn, type EmailInReader } from "../../kernel/email-in.ts";
import { undo } from "../../kernel/write.ts";
import { dayIn } from "../../lib/format.ts";
import { q } from "../../tables/ddl.ts";
import { SystemIcon } from "../icons.tsx";
import { Button, PrimaryButton, Shell, TopBar } from "../kit.tsx";
import { company, person, type Env, type RouteDef } from "../routes.ts";
import { shellFor } from "./frame.tsx";

let mark: Uint8Array | undefined;
const bikeMark = () => (mark ??= new Uint8Array(readFileSync(fileURLToPath(new URL("../email-logo.png", import.meta.url)))));

const OP: Record<string, string> = { add: "Added", change: "Changed", move: "Moved", delete: "Deleted" };

export const emailRoutes: RouteDef[] = [
  {
    method: "get",
    path: "/email-logo.png",
    access: "root",
    handle: (c) => c.body(bikeMark() as never, 200, { "Content-Type": "image/png", "Cache-Control": "public, max-age=86400" }),
  },
  {
    method: "get",
    path: "/logo.png",
    access: "company",
    handle: async (c, d) => {
      const logo = await companyLogo(d.sql, company(c).address);
      if (!logo) return c.body(bikeMark() as never, 200, { "Content-Type": "image/png", "Cache-Control": "public, max-age=3600" });
      return c.body(logo.bytes as never, 200, { "Content-Type": logo.mime, "Cache-Control": "public, max-age=86400" });
    },
  },
  {
    method: "get",
    path: "/undo",
    access: "person",
    handle: async (c, d) => {
      const set = c.req.query("set") ?? "";
      const co = company(c);
      const me = person(c);
      const said = c.req.query("done") ? "Undone." : (c.req.query("problem") ?? "");
      let way: string | null = null;
      const lines = await asPerson(d.sql, co.address, me.id, d.now(), async (call) => {
        if (!/^[0-9a-f-]{36}$/.test(set)) return null;
        const s = q(call.setup.schema);
        const [cs] = await call.tx.unsafe<{ who: string | null; way: string }[]>(`select who, way from ${s}.change_sets where id = $1`, [set]);
        way = cs?.way ?? null;
        if (!cs || (cs.who !== me.id && !me.admin)) return null;
        const out: string[] = [];
        for (const ch of await call.tx.unsafe<{ app: string; sheet: string; row_id: string; op: string; before: never; after: never }[]>(`select app, sheet, row_id, op, before, after from ${s}.changes where change_set = $1 order by n`, [set])) {
          const app = appOf(call.setup, ch.app);
          const sheet = sheetOf(app, ch.sheet);
          const [r] = await call.tx.unsafe(`select * from ${tableOf(call.setup, app, sheet)} where __id = $1`, [ch.row_id]);
          const title = await titleOf(call, app, sheet, r ? fromColumns(sheet, r) : (ch.after ?? ch.before ?? {}));
          out.push(`${OP[ch.op] ?? "Changed"} ${title} in ${app.file.name}`);
        }
        return out;
      });
      const shell = await shellFor(c, d);
      return c.html(
        <Shell shell={shell} title="Undo">
          <TopBar title="Undo" icon={<SystemIcon page="audit" />} />
          <div class="mx-auto flex w-full max-w-[560px] flex-col gap-4 px-6 pt-10">
            {lines === null ? (
              <p class="m-0 text-[15px] text-muted">That change isn't yours to undo, or it isn't in the record.</p>
            ) : (
              <>
                <p class="m-0 text-base">{way === "note" ? "Undo this change you made from an update note?" : "Undo this change you made by email?"}</p>
                <ul class="m-0 flex flex-col gap-1 pl-5 text-[15px]">
                  {lines.map((l) => (
                    <li>{l}</li>
                  ))}
                </ul>
                {said ? <p class={said === "Undone." ? "m-0 text-[15px] text-ink" : "m-0 text-[15px] text-danger"}>{said}</p> : null}
                {said === "Undone." ? null : (
                  <form method="post" action={`/undo?set=${set}`} class="flex gap-2">
                    <PrimaryButton class="w-auto px-4">Undo</PrimaryButton>
                    <a href="/home">
                      <Button>Keep it</Button>
                    </a>
                  </form>
                )}
              </>
            )}
          </div>
        </Shell>,
      );
    },
  },
  {
    method: "post",
    path: "/undo",
    access: "person",
    partOf: "/undo",
    handle: async (c, d) => {
      const set = c.req.query("set") ?? "";
      const now = d.now();
      try {
        await undo(d.sql, { company: company(c).address, person: person(c).id, way: "screen", today: dayIn(now, company(c).timeZone), now }, set);
      } catch (e) {
        if (!(e instanceof KernelError)) throw e;
        return c.redirect(`/undo?set=${set}&problem=${encodeURIComponent(e.message)}`, 303);
      }
      return c.redirect(`/undo?set=${set}&done=1`, 303);
    },
  },
];

// Postmark's inbound webhook: its address carries the secret as basic auth (POSTMARK_INBOUND_SECRET). Answers 200 to
// anything it may give up on, so a reply left unread isn't posted again. An email to an app's own address (email in,
// H2) is taken as a proposed row; anything else as a reply.
export function mountInbound(app: Hono<Env>, sql: postgres.Sql, read: Reader = NO_READER, now: () => Date = () => new Date(), readIn: EmailInReader = NO_EMAIL_READER) {
  app.post("/email/inbound", async (c) => {
    const secret = process.env.POSTMARK_INBOUND_SECRET;
    if (!secret) return c.body(null, 404);
    const auth = c.req.header("authorization") ?? "";
    const given = auth.startsWith("Basic ") ? Buffer.from(auth.slice(6), "base64").toString().split(":").slice(1).join(":") : "";
    if (given !== secret) return c.body(null, 401);
    const body = (await c.req.json().catch(() => null)) as Record<string, unknown> | null;
    if (!body) return c.body(null, 400);
    const m = fromPostmark(body);
    const taken = m.to.some((a) => readEmailInAddress(a)) ? await takeEmailIn(sql, m, readIn, now()) : await takeReply(sql, m, read, now());
    return c.json({ taken: taken.taken });
  });
}
