// The frame every signed-in page shares (the sidebar's apps and counts, read with the person's own access), Home's
// first form (F9 fills it), the live updates, and the cards for a missing page or something gone wrong.
import { streamSSE } from "hono/streaming";
import { appsFor, asPerson } from "../../kernel/reads.ts";
import { waitingCounts } from "../../kernel/waiting.ts";
import { CAP_COLOR_ORDER, CAP_COLORS } from "../../lib/cap-colors.ts";
import { dailyHeading, firstName } from "../../lib/greeting.ts";
import { schemaFor } from "../../tables/apply.ts";
import { q } from "../../tables/ddl.ts";
import { Button, Document, linkClass, MessageCard, Shell, TopBar, type ShellProps } from "../kit.tsx";
import { SystemIcon } from "../icons.tsx";
import { company, person, type Ctx, type Deps, type RouteDef } from "../routes.ts";

// What the sidebar shows this person: their apps in order, each in its colour (cycling in the fixed order), how many
// rows wait on them in each, and how many people the company has.
export async function shellFor(c: Ctx, d: Deps): Promise<ShellProps> {
  const co = company(c);
  const me = person(c);
  const apps = await asPerson(d.sql, co.address, me.id, d.now(), (call) => appsFor(call));
  const counts = await waitingCounts(d.sql, co.address, me.id);
  const [n] = await d.sql.unsafe<{ n: number }[]>(`select count(*)::int as n from ${q(schemaFor(co.address))}.people`);
  const order = (await d.sql.unsafe<{ id: string }[]>(`select id from ${q(schemaFor(co.address))}.apps order by position`)).map((a) => a.id);
  return {
    company: co.name,
    peopleCount: n?.n ?? 0,
    person: { name: me.name, email: me.email, admin: me.admin },
    apps: apps.map((a) => ({ id: a.key, name: a.file.name, icon: a.file.icon, color: CAP_COLORS[CAP_COLOR_ORDER[order.indexOf(a.id) % CAP_COLOR_ORDER.length]!], waiting: counts[a.id] ?? counts[a.key] ?? 0 })),
    toDo: Object.values(counts).reduce((s, x) => s + x, 0),
    path: new URL(c.req.url).pathname,
  };
}

const dayIn = (at: Date, timeZone: string) => new Intl.DateTimeFormat("en-CA", { timeZone }).format(at);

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
    method: "get",
    path: "/home",
    access: "person",
    handle: async (c, d) => {
      const co = company(c);
      const me = person(c);
      const shell = await shellFor(c, d);
      return c.html(
        <Shell shell={shell} title="Home">
          <TopBar title="Home" icon={<SystemIcon page="home" />} />
          <section class="mx-auto mt-[18vh] flex w-[720px] max-w-full flex-col items-center gap-6 px-6">
            <h2 class="m-0 text-center text-[28px] font-semibold tracking-[-0.02em]">{dailyHeading(me.id, dayIn(d.now(), co.timeZone), firstName(me.name), co.shortName)}</h2>
          </section>
        </Shell>,
      );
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
