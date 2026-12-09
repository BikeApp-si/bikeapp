// AI credits (Bike 1's P1), admins only (the kernel refuses everyone else too): /credits in Settings' own layout (this
// month's credits, what they went on, the newest tasks) and /credits/tasks, every task this month on the shared table.
// Opened from the ring in the sidebar's top block. Hosted only.
import { formatDate, formatDay, US } from "../lib/format.ts";
import { Icon } from "../web/icons.tsx";
import { cn, Shell, TopBar } from "../web/kit.tsx";
import { shellFor } from "../web/pages/frame.tsx";
import { company, person, type RouteDef } from "../web/routes.ts";
import { CHECK, FOOT, Grid, Head, ROW as TABLE_ROW, TOOLBAR, UNDER_TOOLBAR } from "../web/table/grid.tsx";
import { aiTasks, creditsView, type AiTask, type CreditsView } from "./ai/credits.ts";
import { PILOT_EMAIL } from "./pilot.ts";
import { CREDITS, n } from "./pricing.ts";

// Settings' rows (src/web/pages/settings.tsx).
const COLUMN = "mx-auto flex max-w-[800px] flex-col";
const LABEL = "flex min-h-8 items-center justify-between pt-3.5 pb-1 text-[15px] font-medium text-muted";
const ROW = "flex items-center gap-4 border-b border-fill py-3";
const LAST_ROW = "flex items-center gap-4 py-3";

const PLAN: Record<CreditsView["plan"], string> = { business: "Business", education: "Education", enterprise: "Enterprise" };
const NEWEST = 6;
const day = (d: Date) => formatDate(d.toISOString().slice(0, 10), US);
const dayShort = (d: Date) => formatDay(d.toISOString().slice(0, 10), US);

function Meter({ left, total }: { left: number; total: number }) {
  const share = total ? Math.max(0, Math.min(1, left / total)) : 0;
  return (
    <span aria-hidden="true" class="h-1 w-40 overflow-hidden rounded-full bg-fill">
      <span class={cn("block h-full rounded-full", share < 0.1 ? "bg-[#DC2626]" : "bg-icon")} style={`width:${share * 100}%`} />
    </span>
  );
}

function Line({ label, last, children }: { label: string; last?: boolean; children?: unknown }) {
  return (
    <div class={last ? LAST_ROW : ROW}>
      <span class="flex-1 text-base font-medium">{label}</span>
      {children as never}
    </div>
  );
}

function CreditsSummary({ c, tasks }: { c: CreditsView; tasks: AiTask[] }) {
  const total = c.allowance + c.granted;
  return (
    <div class={COLUMN}>
      <section aria-label="This month" class="flex flex-col">
        <div class={LABEL}>This month</div>
        <Line label="Remaining">
          <Meter left={c.left} total={total} />
          <span class="text-base">
            {n(c.left)} of {n(total)}
          </span>
        </Line>
        <Line label="Plan">
          <span class="text-base">
            {PLAN[c.plan]} · {c.onTrial ? "free trial" : `month ${c.period.n}`}
          </span>
        </Line>
        {c.trialEnded ? (
          <Line label="Trial" last>
            <span class="text-base">ended {day(c.period.end)}</span>
          </Line>
        ) : (
          <Line label={c.onTrial ? "Trial ends" : "Refills"} last>
            <span class="text-base">{c.onTrial ? day(c.period.end) : `to ${n(c.plan === "enterprise" ? c.allowance : CREDITS.monthly)} on ${day(c.period.end)}`}</span>
          </Line>
        )}
      </section>
      {c.spent.length ? (
        <section aria-label="Used this month" class="flex flex-col">
          <div class={LABEL}>Used this month</div>
          {c.spent.map((s, i) => (
            <div class={i === c.spent.length - 1 ? LAST_ROW : ROW}>
              <span class="flex-1 text-base font-medium">{s.on}</span>
              <span class="text-base text-muted">{n(s.credits)}</span>
            </div>
          ))}
        </section>
      ) : null}
      {tasks.length ? (
        <section aria-label="Tasks this month" class="flex flex-col">
          <div class={LABEL}>Tasks this month</div>
          {tasks.slice(0, NEWEST).map((t, i) => (
            <div class={i === Math.min(NEWEST, tasks.length) - 1 ? LAST_ROW : ROW}>
              <span class="flex min-w-0 flex-1 flex-col gap-0.5">
                <span class="truncate text-base font-medium">{t.title}</span>
                <span class="text-[14px] text-muted">
                  {dayShort(t.at)} · {t.who}
                  {t.href ? (
                    <>
                      {" · "}
                      <a href={t.href} class="text-primary-text hover:text-primary-hover">
                        View chat
                      </a>
                    </>
                  ) : null}
                </span>
              </span>
              <span class="text-base text-muted">{n(t.credits)}</span>
            </div>
          ))}
          {tasks.length > NEWEST ? (
            <a href="/credits/tasks" class="self-start pt-1 text-[14px] font-medium text-primary-text hover:text-primary-hover">
              Show all {tasks.length} tasks
            </a>
          ) : null}
        </section>
      ) : null}
      <p class="m-0 pt-3.5 text-[14.5px] leading-[1.55] text-muted">
        Bike uses AI to build and change your apps, read documents and answer reports; everyday work uses almost none. Need more? Write to {PILOT_EMAIL}.
      </p>
    </div>
  );
}

function TasksTable({ tasks }: { tasks: AiTask[] }) {
  const sum = tasks.reduce((s, t) => s + t.credits, 0);
  return (
    <div class="flex min-h-0 flex-1 flex-col overflow-auto pb-5">
      <div class={TOOLBAR}>
        <span class="inline-flex h-7 items-center gap-3 px-2 text-[14.5px] font-medium">
          <Icon name="sparkles" size={16} class="text-icon" />
          All tasks this month <span class="font-normal text-muted">· {tasks.length}</span>
        </span>
      </div>
      <div style={UNDER_TOOLBAR}>
        <Grid label="AI tasks">
          <thead>
            <tr>
              <th class={CHECK} />
              <Head icon="type">Task</Head>
              <Head icon="tag">Kind</Head>
              <Head icon="calendar" sorted="desc">
                When
              </Head>
              <Head icon="user">Who</Head>
              <Head icon="type">Chat</Head>
              <Head icon="hash" right>
                Credits
              </Head>
            </tr>
          </thead>
          <tbody>
            {tasks.map((t) => (
              <tr class={TABLE_ROW}>
                <td class={CHECK} />
                <td>{t.title}</td>
                <td>
                  <span class="inline-flex h-[22px] items-center rounded-[5px] bg-fill px-1.5 text-[13.5px] text-nav">{t.kind}</span>
                </td>
                <td class="text-muted">{dayShort(t.at)}</td>
                <td>{t.who}</td>
                <td>
                  {t.href ? (
                    <a href={t.href} class="text-primary-text hover:text-primary-hover">
                      View chat
                    </a>
                  ) : (
                    <span class="text-muted">—</span>
                  )}
                </td>
                <td class="text-right">{n(t.credits)}</td>
              </tr>
            ))}
            <tr class={FOOT}>
              <td class={CHECK} />
              <td>Count {tasks.length}</td>
              <td />
              <td />
              <td />
              <td />
              <td class="text-right">Sum {n(sum)}</td>
            </tr>
          </tbody>
        </Grid>
      </div>
    </div>
  );
}

export const creditsRoutes: RouteDef[] = [
  {
    method: "get",
    path: "/credits",
    access: "admin",
    handle: async (c, d) => {
      const [co, me] = [company(c), person(c)];
      const [credits, tasks] = [await creditsView(d.sql, co.address, me.id, d.now()), await aiTasks(d.sql, co.address, me.id, d.now())];
      return c.html(
        <Shell shell={await shellFor(c, d)} title="AI credits">
          <TopBar title="AI credits" icon={<Icon name="sparkles" />} />
          <div class="flex-1 overflow-auto px-8 pt-2 pb-5">
            <CreditsSummary c={credits} tasks={tasks} />
          </div>
        </Shell>,
      );
    },
  },
  {
    method: "get",
    path: "/credits/tasks",
    access: "admin",
    handle: async (c, d) => {
      const tasks = await aiTasks(d.sql, company(c).address, person(c).id, d.now());
      return c.html(
        <Shell shell={await shellFor(c, d)} title="AI credits">
          <TopBar title="AI credits" icon={<Icon name="sparkles" />} />
          <TasksTable tasks={tasks} />
        </Shell>,
      );
    },
  },
];
