// People (7f, 7g, M28, F12): everyone in a table with search and a team filter, for everyone; the Org chart beside
// it, read only; a person opened in the side panel with their roles. Admins add a person and import the team CSV.
import type { Child } from "hono/jsx";
import { KernelError } from "../../kernel/company.ts";
import { orgChart, type OrgNode } from "../../kernel/org-chart.ts";
import { addPerson, importPeopleCsv, listPeople, rolesHeld, teamsOf, type PersonRow } from "../../kernel/people-list.ts";
import { checkNewPerson } from "../../kernel/people.ts";
import { asPerson } from "../../kernel/reads.ts";
import { formatDate, tenure } from "../../lib/format.ts";
import { Icon, SystemIcon } from "../icons.tsx";
import { cn, inputClass, Segmented, Shell, TopBar } from "../kit.tsx";
import { company, person, type Ctx, type Deps, type RouteDef } from "../routes.ts";
import { CHECK, Grid, Head, Pill, PersonChip, QUIET, ROW, TitleTile, TOOLBAR, UNDER_TOOLBAR } from "../table/grid.tsx";
import { shellFor } from "./frame.tsx";

const OUTLINED = "inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-[6px] border border-line bg-white px-3 text-[14.5px] font-medium whitespace-nowrap text-ink hover:bg-page";
const PRIMARY = "inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-[6px] bg-primary px-3 text-[14.5px] font-medium whitespace-nowrap text-white hover:bg-primary-hover";
const LINE = "bg-[#CAD5E2]";

const asMe = <T,>(c: Ctx, d: Deps, fn: Parameters<typeof asPerson<T>>[4]) => asPerson(d.sql, company(c).address, person(c).id, d.now(), fn);
const linkTo = (c: Ctx, extra: Record<string, string | undefined>) => {
  const p = new URLSearchParams();
  for (const k of ["tab", "q", "team"]) if (c.req.query(k)) p.set(k, c.req.query(k)!);
  for (const [k, v] of Object.entries(extra)) v === undefined ? p.delete(k) : p.set(k, v);
  const s = p.toString();
  return `/people${s ? `?${s}` : ""}`;
};

function Card({ p, href, open }: { p: PersonRow; href: string; open: boolean }) {
  return (
    <a href={href} class={cn("flex h-14 w-full items-center gap-2.5 rounded-[8px] border border-line bg-white px-3 text-left hover:bg-page", open && "!bg-primary-light")}>
      <span class="inline-flex size-7 shrink-0 items-center justify-center rounded-[8px] bg-line text-[12.5px] font-medium text-ink">{p.name.trim().charAt(0).toUpperCase()}</span>
      <span class="min-w-0">
        <span class="block truncate text-[15px] font-medium text-ink">{p.name}</span>
        {p.title ? <span class="block truncate text-[13.5px] text-muted">{p.title}</span> : null}
      </span>
    </a>
  );
}

function Stack({ nodes, href, open }: { nodes: OrgNode<PersonRow>[]; href: (id: string) => string; open: string | null }) {
  return (
    <ul class="m-0 ml-6 list-none p-0">
      {nodes.map((n, i) => (
        <li class="relative pt-2 pl-5">
          <span aria-hidden="true" class={cn("absolute top-0 left-0 w-px", LINE, i === nodes.length - 1 ? "h-9" : "h-full")} />
          <span aria-hidden="true" class={cn("absolute top-9 left-0 h-px w-5", LINE)} />
          <Card p={n.person} href={href(n.person.id)} open={open === n.person.id} />
          {n.reports.length ? <Stack nodes={n.reports} href={href} open={open} /> : null}
        </li>
      ))}
    </ul>
  );
}

function OrgChart({ people, href, open }: { people: PersonRow[]; href: (id: string) => string; open: string | null }) {
  const { tops, noManager } = orgChart(people);
  return (
    <div class="flex min-h-0 flex-1 flex-col items-center overflow-auto px-6 pt-10 pb-10" aria-label="Org chart">
      <div class="flex flex-col items-center gap-10">
        {tops.map((node) => {
          const many = node.reports.length;
          return (
            <div class="flex flex-col items-center">
              <div class="w-[260px]">
                <Card p={node.person} href={href(node.person.id)} open={open === node.person.id} />
              </div>
              {many ? (
                <>
                  <span aria-hidden="true" class={cn("h-7 w-px", LINE)} />
                  <ul class="m-0 flex list-none p-0">
                    {node.reports.map((r, i) => (
                      <li class="relative w-[308px] px-6 pt-7">
                        {many > 1 ? <span aria-hidden="true" class={cn("absolute top-0 h-px", LINE, i === 0 ? "right-0 left-1/2" : i === many - 1 ? "right-1/2 left-0" : "inset-x-0")} /> : null}
                        <span aria-hidden="true" class={cn("absolute top-0 left-1/2 h-7 w-px", LINE)} />
                        <Card p={r.person} href={href(r.person.id)} open={open === r.person.id} />
                        {r.reports.length ? <Stack nodes={r.reports} href={href} open={open} /> : null}
                      </li>
                    ))}
                  </ul>
                </>
              ) : null}
            </div>
          );
        })}
      </div>
      {noManager.length ? (
        <section aria-label="No manager" class="mt-12 w-full max-w-[924px] border-t border-line px-6 pt-5">
          <h2 class="m-0 mb-3 text-[15px] font-normal text-muted">No manager</h2>
          <div class="grid grid-cols-3 gap-x-12 gap-y-3">
            {noManager.map((p) => (
              <Card p={p} href={href(p.id)} open={open === p.id} />
            ))}
          </div>
        </section>
      ) : null}
    </div>
  );
}

// name: what the panel is read out as, when it isn't its heading (a person's panel is named for the person).
function Side({ label, name, close, children }: { label: string; name?: string; close: string; children?: Child }) {
  return (
    <aside role="dialog" aria-label={name ?? label} class="absolute inset-y-0 right-0 z-20 flex w-[560px] flex-col border-l border-line bg-white">
      <div class="flex h-14 shrink-0 items-center gap-1 border-b border-line pr-3 pl-6">
        <span class="flex-1 text-[15px] font-medium text-ink">{label}</span>
        <a href={close} aria-label="Close" class="inline-flex size-8 items-center justify-center rounded-[6px] text-icon hover:bg-fill">
          <Icon name="x" size={16} />
        </a>
      </div>
      {children}
    </aside>
  );
}

const Row = ({ label, children }: { label: string; children?: Child }) => (
  <div class="flex min-h-9 items-center gap-3 text-[15px]">
    <span class="w-[132px] shrink-0 text-muted">{label}</span>
    <span class="flex flex-1 flex-wrap items-center gap-2 text-ink">{children}</span>
  </div>
);

function PersonPanel({ p, roles, today, close }: { p: PersonRow; roles: string[]; today: string; close: string }) {
  return (
    <Side label="People" name={p.name} close={close}>
      <div class="flex flex-col gap-1 overflow-auto px-6 py-5">
        <div class="mb-3 flex items-center gap-3">
          <span class="inline-flex size-12 items-center justify-center rounded-[10px] bg-line text-[18px] font-medium text-ink">{p.name.trim().charAt(0).toUpperCase()}</span>
          <span class="flex flex-col">
            <span class="text-[20px] font-semibold text-ink">{p.name}</span>
            <span class="text-[15px] text-muted">{[p.title, p.team].filter(Boolean).join(" · ")}</span>
          </span>
        </div>
        <Row label="Work email">{p.email}</Row>
        <Row label="Manager">{p.manager ? <PersonChip name={p.manager.name} /> : "—"}</Row>
        <Row label="Start date">{p.startDate ? `${formatDate(p.startDate)} · ${tenure(p.startDate, today)}` : "—"}</Row>
        <Row label="Admin">{p.isAdmin ? "Yes" : "No"}</Row>
        <Row label="Roles">{roles.length ? roles.join(", ") : "None"}</Row>
      </div>
    </Side>
  );
}

function AddPanel({ people, teams, close, typed, errors }: { people: PersonRow[]; teams: string[]; close: string; typed: Record<string, string>; errors: Record<string, string> }) {
  const field = (name: string, label: string, input: Child) => (
    <label class="flex flex-col gap-1.5 text-[14.5px]">
      <span class="font-medium text-ink">{label}</span>
      {input}
      {errors[name] ? <span class="text-[13.5px] text-[#B42318]">{errors[name]}</span> : null}
    </label>
  );
  return (
    <Side label="Add a person" close={close}>
      <form method="post" action="/people/add" class="flex flex-1 flex-col gap-4 overflow-auto px-6 py-5">
        {errors.form ? <p class="m-0 text-[14.5px] text-[#B42318]">{errors.form}</p> : null}
        {field("name", "Full name", <input name="name" value={typed.name ?? ""} class={inputClass} autofocus />)}
        {field("email", "Work email", <input name="email" type="email" value={typed.email ?? ""} class={inputClass} />)}
        {field("title", "Job title", <input name="title" value={typed.title ?? ""} class={inputClass} />)}
        {field(
          "team",
          "Team",
          <input name="team" list="teams" value={typed.team ?? ""} class={inputClass} />,
        )}
        <datalist id="teams">
          {teams.map((t) => (
            <option value={t} />
          ))}
        </datalist>
        {field(
          "managerId",
          "Manager",
          <select name="managerId" class={inputClass}>
            <option value="">No manager</option>
            {people.map((p) => (
              <option value={p.id} selected={typed.managerId === p.id}>
                {p.name}
              </option>
            ))}
          </select>,
        )}
        {field("startDate", "Start date", <input name="startDate" type="date" value={typed.startDate ?? ""} class={inputClass} />)}
        <div class="mt-auto flex justify-end gap-2 border-t border-line pt-4">
          <a href={close} class={OUTLINED}>
            Cancel
          </a>
          <button type="submit" class={PRIMARY}>
            Add person
          </button>
        </div>
      </form>
    </Side>
  );
}

function ImportPanel({ close, problem }: { close: string; problem?: string }) {
  return (
    <Side label="Import CSV" close={close}>
      <form method="post" action="/people/import" enctype="multipart/form-data" class="flex flex-1 flex-col gap-4 px-6 py-5">
        <p class="m-0 text-[15px] leading-[1.55] text-nav">A CSV with a header row: name and email, and if you have them job title, team, manager's email and start date. Everyone is added at once, or no one.</p>
        <input type="file" name="file" accept=".csv,text/csv" required class="text-[14.5px]" />
        {problem ? <p class="m-0 text-[14.5px] text-[#B42318]">{problem}</p> : null}
        <div class="mt-auto flex justify-end gap-2 border-t border-line pt-4">
          <a href={close} class={OUTLINED}>
            Cancel
          </a>
          <button type="submit" class={PRIMARY}>
            Import
          </button>
        </div>
      </form>
    </Side>
  );
}

async function peoplePage(c: Ctx, d: Deps, panel?: { add?: { typed: Record<string, string>; errors: Record<string, string> }; importProblem?: string }) {
  const me = person(c);
  const chart = c.req.query("tab") === "chart";
  const search = c.req.query("q") ?? "";
  const team = c.req.query("team") ?? "";
  const open = c.req.query("person") ?? null;
  const shell = await shellFor(c, d);
  const { all, shown, teams, roles, today } = await asMe(c, d, async (call) => {
    const all = await listPeople(call);
    return {
      all,
      shown: await listPeople(call, { ...(search ? { search } : {}), ...(team ? { team } : {}) }),
      teams: await teamsOf(call),
      roles: open && all.some((p) => p.id === open) ? await rolesHeld(call, open) : [],
      today: call.ctx.today,
    };
  });
  const close = linkTo(c, { person: undefined, new: undefined, import: undefined });
  const opened = open ? all.find((p) => p.id === open) : undefined;
  const adding = me.admin && (panel?.add || c.req.query("new") === "1");
  const importing = me.admin && (panel?.importProblem !== undefined || c.req.query("import") === "1");
  return c.html(
    <Shell shell={shell} title="People">
      <div class="relative flex min-h-0 flex-1 flex-col">
        <TopBar title="People" icon={<SystemIcon page="people" />}>
          <Segmented
            label="People or Org chart"
            items={[
              { label: <><Icon name="users" size={14} />People</>, href: "/people", active: !chart },
              { label: <><Icon name="network" size={14} />Org chart</>, href: "/people?tab=chart", active: chart },
            ]}
          />
          {me.admin && !chart ? (
            <>
              <a href={linkTo(c, { import: "1" })} class={OUTLINED}>
                <Icon name="upload" size={16} />
                Import CSV
              </a>
              <a href={linkTo(c, { new: "1" })} class={PRIMARY}>
                <Icon name="plus" size={16} strokeWidth={2} />
                Add a person
              </a>
            </>
          ) : null}
        </TopBar>
        {chart ? (
          <OrgChart people={all} href={(id) => linkTo(c, { person: id })} open={open} />
        ) : (
          <div class="flex min-h-0 flex-1 flex-col overflow-auto pb-5" style={UNDER_TOOLBAR}>
            <form class={TOOLBAR} method="get" action="/people" x-data {...{ "@change": "$el.submit()" }}>
              <label class="inline-flex h-7 w-64 shrink-0 items-center gap-3 rounded-[6px] px-2 text-[14.5px] text-muted hover:bg-active-nav focus-within:text-ink focus-within:ring-1 focus-within:ring-line">
                <Icon name="search" size={16} />
                <input type="search" name="q" value={search} aria-label="Search people" placeholder="Search" autocomplete="off" class="min-w-0 flex-1 bg-transparent outline-none placeholder:text-muted" />
              </label>
              <select name="team" aria-label="Team" class={cn(QUIET, "appearance-none bg-transparent outline-none")}>
                <option value="">All teams</option>
                {teams.map((t) => (
                  <option value={t} selected={t === team}>
                    {t}
                  </option>
                ))}
              </select>
            </form>
            <Grid label="People">
              <thead>
                <tr>
                  <th class={CHECK} />
                  {/* Each header with its type's icon, as T1's tables have them. */}
                  <Head icon="user">Name</Head>
                  <Head icon="type">Job title</Head>
                  <Head icon="tag" class="w-[120px]">Team</Head>
                  <Head icon="user" class="w-40">Manager</Head>
                  <Head icon="mail">Email</Head>
                  <Head icon="calendar" class="w-[120px]">Start date</Head>
                </tr>
              </thead>
              <tbody>
                {shown.map((p) => (
                  <tr class={cn(ROW, open === p.id && "!bg-primary-light")}>
                    <td class={CHECK} />
                    <td>
                      <a href={linkTo(c, { person: p.id })} class="text-ink">
                        <TitleTile id={p.id} name={p.name} />
                      </a>
                    </td>
                    <td>{p.title ?? ""}</td>
                    <td>{p.team ?? ""}</td>
                    <td>{p.manager ? <PersonChip name={p.manager.name} /> : p.noManager ? <Pill tone="yellow" class="text-[13px] font-medium">No manager</Pill> : "—"}</td>
                    <td class="text-muted">{p.email}</td>
                    <td>{p.startDate ? formatDate(p.startDate) : ""}</td>
                  </tr>
                ))}
              </tbody>
            </Grid>
          </div>
        )}
        {opened ? <PersonPanel p={opened} roles={roles} today={today} close={close} /> : null}
        {adding ? <AddPanel people={all} teams={teams} close={close} typed={panel?.add?.typed ?? {}} errors={panel?.add?.errors ?? {}} /> : null}
        {importing ? <ImportPanel close={close} {...(panel?.importProblem ? { problem: panel.importProblem } : {})} /> : null}
      </div>
    </Shell>,
  );
}

export const peopleRoutes: RouteDef[] = [
  { method: "get", path: "/people", access: "person", handle: (c, d) => peoplePage(c, d) },
  {
    method: "post",
    path: "/people/add",
    access: "person",
    partOf: "/people",
    handle: async (c, d) => {
      const form = await c.req.parseBody();
      const typed = Object.fromEntries(["name", "email", "title", "team", "managerId", "startDate"].map((k) => [k, typeof form[k] === "string" ? (form[k] as string) : ""]));
      try {
        const { id } = await asMe(c, d, (call) =>
          addPerson({ ...call, ctx: { ...call.ctx, now: d.now() } }, { name: typed.name!, email: typed.email!, title: typed.title || null, team: typed.team || null, managerId: typed.managerId || null, startDate: typed.startDate || null }),
        );
        return c.redirect(`/people?person=${id}`, 303);
      } catch (e) {
        if (!(e instanceof KernelError)) throw e;
        const fields = checkNewPerson({ name: typed.name!, email: typed.email!, startDate: typed.startDate || null });
        return peoplePage(c, d, { add: { typed, errors: Object.keys(fields).length ? fields : { form: e.errors.join(" ") } } });
      }
    },
  },
  {
    method: "post",
    path: "/people/import",
    access: "person",
    partOf: "/people",
    handle: async (c, d) => {
      const form = await c.req.parseBody();
      const file = form.file;
      if (!(file instanceof File) || !file.size) return peoplePage(c, d, { importProblem: "Choose the CSV file first." });
      try {
        await asMe(c, d, async (call) => importPeopleCsv({ ...call, ctx: { ...call.ctx, now: d.now() } }, { name: file.name, text: await file.text() }));
        return c.redirect("/people", 303);
      } catch (e) {
        if (!(e instanceof KernelError)) throw e;
        return peoplePage(c, d, { importProblem: e.errors.join(" ") });
      }
    },
  },
];
