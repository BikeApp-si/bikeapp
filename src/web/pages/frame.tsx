// The frame every signed-in page shares (the sidebar's apps and counts, read with the person's own access), the live
// updates, and the cards for a missing page or something gone wrong.
import { streamSSE } from "hono/streaming";
import { inBooks } from "../../books/access.ts";
import { draftsToPost } from "../../books/drafts.ts";
import { emailProposalsFor } from "../../kernel/email-in.ts";
import { appsFor, asPerson } from "../../kernel/reads.ts";
import { waitingCounts } from "../../kernel/waiting.ts";
import { appColours } from "../../kernel/app-colours.ts";
import { CAP_COLORS } from "../../lib/cap-colors.ts";
import { creditsCount } from "../credits-ring.ts";
import { schemaFor } from "../../tables/apply.ts";
import { q } from "../../tables/ddl.ts";
import { Button, Document, linkClass, MessageCard, SidebarNav, type ShellProps } from "../kit.tsx";
import { company, person, type Ctx, type Deps, type RouteDef } from "../routes.ts";

// What the sidebar shows this person: their apps in order, each in its colour (cycling in the fixed order), how many
// rows wait on them in each, and how many people the company has.
export async function shellFor(c: Ctx, d: Deps, path = new URL(c.req.url).pathname): Promise<ShellProps> {
  const co = company(c);
  const me = person(c);
  const apps = await asPerson(d.sql, co.address, me.id, d.now(), (call) => appsFor(call));
  const counts = await waitingCounts(d.sql, co.address, me.id);
  const [n] = await d.sql.unsafe<{ n: number }[]>(`select count(*)::int as n from ${q(schemaFor(co.address))}.people`);
  const colours = await appColours(d.sql, co.address);
  const [books] = await d.sql.unsafe<{ books_role: string | null; title: string | null }[]>(`select books_role, title from ${q(schemaFor(co.address))}.people where id = $1`, [me.id]);
  // A6: drafts rules raised wait on everyone who may post them.
  const drafts = me.admin || books?.books_role === "accountant" ? (await inBooks(d.sql, { company: co.address, person: me.id }, draftsToPost)).length : 0;
  // H2: rows proposed from their emails wait on them too.
  const emailed = (await emailProposalsFor(d.sql, { company: co.address, person: me.id, now: d.now() })).length;
  return {
    company: co.name,
    peopleCount: n?.n ?? 0,
    person: { name: me.name, email: me.email, admin: me.admin, title: books?.title ?? null },
    apps: apps.map((a) => ({ id: a.key, name: a.file.name, icon: a.file.icon, color: CAP_COLORS[colours.get(a.id) ?? "violet"], waiting: counts[a.id] ?? counts[a.key] ?? 0 })),
    toDo: Object.values(counts).reduce((s, x) => s + x, drafts + emailed),
    path,
    books: me.admin || books?.books_role === "accountant" || books?.books_role === "viewer",
    credits: me.admin && creditsCount() ? await creditsCount()!(d.sql, co.address, d.now()) : null,
  };
}

export function NotFoundCard({ home }: { home: { href: string; label: string } }) {
  return (
    <Document title="Page not found">
      <MessageCard title="Page not found" text="There’s nothing at this address.">
        <a href={home.href} class="inline-flex h-9 w-full items-center justify-center rounded-[6px] bg-primary text-base font-medium text-white hover:bg-primary-hover">
          {home.label}
        </a>
      </MessageCard>
    </Document>
  );
}

// X4: an address with no company.
export function NoCompanyCard() {
  return (
    <Document title="No workspace at this address">
      <MessageCard title="No workspace at this address" text="Check the address, or ask your admin for your company’s Bike address." />
    </Document>
  );
}

// The Bike on a company's own server before first run (install/README.md): no company yet.
export function NotSetUpCard() {
  return (
    <Document title="Bike isn’t set up yet">
      <MessageCard title="Bike isn’t set up yet" text="Whoever installed Bike makes your company and its first admin on Bike’s server, with first run." />
    </Document>
  );
}

export function ErrorCard({ signIn }: { signIn: boolean }) {
  return (
    <Document title="Something went wrong">
      <MessageCard title="Something went wrong" text="Please try again.">
        <Button class="w-full justify-center border-0 bg-primary text-white hover:bg-primary-hover" {...{ onclick: "location.reload()" }}>
          Try again
        </Button>
        {signIn ? (
          <p class="m-0 text-center text-[15px]">
            <a href="/login" class={linkClass}>
              Sign in again
            </a>
          </p>
        ) : null}
      </MessageCard>
    </Document>
  );
}

export const frameRoutes: RouteDef[] = [
  {
    // The sidebar's list again, with its bubbles counted now (on a live update, or after a change on the page).
    method: "get",
    path: "/sidebar",
    access: "person",
    partOf: "/home",
    handle: async (c, d) => {
      const path = c.req.query("path") ?? "/home";
      return c.html(<SidebarNav {...await shellFor(c, d, path.startsWith("/") ? path : "/home")} />);
    },
  },
  {
    // The page's live updates (F7's change notices): which sheets changed, never their values; the page's parts
    // then read again with this person's access.
    method: "get",
    path: "/events",
    access: "person",
    partOf: "/home",
    handle: (c, d) => {
      const co = company(c);
      return streamSSE(c, async (stream) => {
        if (!d.live) return;
        const off = d.live.on(co.address, (changed) => void stream.writeSSE({ event: "change", data: JSON.stringify({ sheets: changed.sheets }) }));
        stream.onAbort(off);
        while (!stream.aborted && !stream.closed) await stream.sleep(25_000).then(() => stream.writeSSE({ event: "ping", data: "" }));
        off();
      });
    },
  },
];
