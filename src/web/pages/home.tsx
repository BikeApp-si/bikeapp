// Home and Chats (F9, screens 3a, 3a1, 12a, 12b), with tasks through chat for every person (decided Dec 6): anyone
// can write to Bike from Home, and each conversation is kept as a chat only its author sees. Home shows the message
// box, the forms the person may fill (Do it yourself) and their recent chats; a chat opens on Home. Bike's answers
// come with the AI paths (F16); what a chat asks for is done through the kernel with the person's own access.
import { listChats, searchChats, type ChatRow, type FoundChat } from "../../kernel/chat-list.ts";
import { readChat } from "../../kernel/chats.ts";
// F16 plans and chat: Bike answers in a chat (src/chat/).
import { ChatMessages, placeholderOf } from "../../chat/chat-view.tsx";
import { saveFile } from "../../chat/files.ts";
import { ReportPanelSlot, reportsForChat } from "../../chat/report-view.tsx";
import { answerBuild, startBuild } from "../../chat/build.ts";
import { addChoicesNow, create, importNow, send } from "../../chat/send.ts";
import { applyUpdates } from "../../chat/update-note.ts";
import { chatView, type ChatView as ChatViewData } from "../../chat/view.ts";
import { KernelError } from "../../kernel/company.ts";
import { doItYourself } from "../../kernel/do-it-yourself.ts";
import { setupDone } from "../../kernel/setup/state.ts";
import { appsFor, asPerson } from "../../kernel/reads.ts";
import { canAtAll } from "../../kernel/call.ts";
import { dayIn } from "../../lib/format.ts";
import { dailyHeading, firstName, partOfDay } from "../../lib/greeting.ts";
import { Icon, SystemIcon } from "../icons.tsx";
import { cn, Shell, TopBar, type ShellApp } from "../kit.tsx";
import { company, person, type Ctx, type Deps, type RouteDef } from "../routes.ts";
import { Grid, Head, ROW, TOOLBAR } from "../table/grid.tsx";
import { shellFor } from "./frame.tsx";
import { building } from "../../tenancy.ts";

export type Action = { label: string; app: string; icon: string; color: string; href: string };

const who = (c: Ctx, d: Deps) => ({ company: company(c).address, person: person(c).id, now: d.now() });

// Do it yourself: the kernel's list (kernel/do-it-yourself.ts), with each app's icon and colour.
async function actionsFor(c: Ctx, d: Deps, apps: ShellApp[]): Promise<Action[]> {
  return asPerson(d.sql, company(c).address, person(c).id, d.now(), async (call) =>
    (await doItYourself(call, d.now())).map((a) =>
      a.app
        ? { label: a.label, app: a.app.file.name, icon: a.app.file.icon, color: apps.find((x) => x.id === a.app!.key)?.color ?? "currentColor", href: a.href }
        : { label: a.label, app: "People", icon: "users", color: "currentColor", href: a.href },
    ),
  );
}

// A file chosen to send is named above the box, with a way to take it off again (Bike 1's chips).
const REMOVE_FILE = "const dt = new DataTransfer(); [...$refs.files.files].filter((_, j) => j !== i).forEach((f) => dt.items.add(f)); $refs.files.files = dt.files; files = files.filter((_, j) => j !== i)";

// The message box: Enter sends, Shift+Enter is a new line; it grows with what is typed.
// typed: a request filled in and not sent (Customize's advice links to Home with ?ask=…, C3).
// into: a spreadsheet for this app's sheet (the app's ⋯ menu, N2), sent with the message.
// note: Update from a note beside Send (H1), on Home's own box: what is typed or attached is read as the person's update.
function MessageBox({ chat, autofocus, placeholder = "Ask about your data, or describe what you need…", typed = "", into, note }: { chat?: string; autofocus?: boolean; placeholder?: string; typed?: string; into?: { app: string; sheet: string } | null; note?: boolean }) {
  return (
    <form method="post" action="/home/chat" enctype="multipart/form-data" class="flex w-full flex-col gap-2 rounded-[12px] border border-line bg-white p-3 shadow-[0_2px_8px_rgba(15,23,43,.06)] focus-within:border-primary-border" x-data="{ files: [] }">
      <div x-show="files.length" x-cloak class="flex flex-wrap gap-1.5">
        <template x-for="(name, i) in files" {...{ ":key": "name" }}>
          <span class="inline-flex h-7 items-center gap-1.5 rounded-[6px] bg-fill px-2 text-[14px] text-ink">
            <Icon name="paperclip" size={13} />
            <span x-text="name" />
            <button type="button" class="inline-flex cursor-pointer text-muted hover:text-ink" {...{ ":aria-label": "'Remove ' + name", "@click": REMOVE_FILE }}>
              <Icon name="x" size={13} strokeWidth={2} />
            </button>
          </span>
        </template>
      </div>
      {chat ? <input type="hidden" name="chat" value={chat} /> : null}
      {into ? (
        <>
          <input type="hidden" name="into" value={into.app} />
          <input type="hidden" name="intoSheet" value={into.sheet} />
        </>
      ) : null}
      <textarea
        name="text"
        rows={2}
        aria-label="Message to Bike"
        placeholder={placeholder}
        autofocus={autofocus}
        class="field-sizing-content max-h-60 min-h-12 w-full resize-none bg-transparent px-1 text-base outline-none placeholder:text-muted"
        {...{
          "@keydown.enter": "if (!$event.shiftKey && !$event.isComposing) { $event.preventDefault(); ($el.value.trim() || files.length) && $el.form.requestSubmit() }",
          // Under a chat it asks for what the chat is doing now, which the polled list carries (a plan arriving).
          ...(chat ? { "@htmx:load.window": "$el.placeholder = document.getElementById('chat-messages')?.dataset.placeholder || $el.placeholder" } : {}),
        }}
      >
        {typed}
      </textarea>
      <div class="flex items-center justify-between">
        <label class="inline-flex size-8 cursor-pointer items-center justify-center rounded-[8px] text-muted hover:bg-page" aria-label="Attach files">
          <Icon name="paperclip" size={16} />
          <input type="file" name="files" multiple class="hidden" accept=".pdf,.docx,.md,.txt,.csv,.xlsx,.zip,.png,.jpg,.jpeg" x-ref="files" {...{ "@change": "files = [...$el.files].map((f) => f.name)" }} />
        </label>
        <div class="flex items-center gap-2">
          {note ? (
            <button type="submit" name="as" value="update" class="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-[8px] border border-line bg-white px-2.5 text-[14.5px] text-nav hover:bg-page">
              <Icon name="notebook-pen" size={15} />
              Update from a note
            </button>
          ) : null}
          <button type="submit" aria-label="Send" class="inline-flex size-8 cursor-pointer items-center justify-center rounded-[8px] bg-primary text-white hover:bg-primary-hover">
            <Icon name="arrow-right" size={16} />
          </button>
        </div>
      </div>
    </form>
  );
}

function SectionHead({ title, link }: { title: string; link?: { href: string; label: string } }) {
  return (
    <div class="flex h-9 items-end justify-between px-1 pb-1.5 text-[15px]">
      <span class="font-medium text-nav">{title}</span>
      {link ? (
        <a href={link.href} class="text-primary-text hover:underline">
          {link.label}
        </a>
      ) : null}
    </div>
  );
}

function DoItYourself({ actions }: { actions: Action[] }) {
  if (!actions.length) return null;
  return (
    <section class="w-full">
      <SectionHead title="Do it yourself" />
      <div class="grid grid-cols-2 gap-x-6">
        {actions.map((a) => (
          <a href={a.href} class="flex h-11 items-center gap-2.5 border-b border-line px-1 text-base hover:bg-page">
            <Icon name={a.icon} color={a.color} />
            <span class="flex-1 truncate">{a.label}</span>
            <span class="text-[14.5px] text-muted">{a.app}</span>
            <Icon name="chevron-right" size={15} color="#90A1B9" />
          </a>
        ))}
      </div>
    </section>
  );
}

function RecentChats({ chats }: { chats: ChatRow[] }) {
  if (!chats.length) return null;
  return (
    <section class="w-full">
      <SectionHead title="Recent chats" link={{ href: "/chats", label: "All chats" }} />
      {chats.map((ch) => (
        <a href={ch.href} class="flex items-center gap-3 border-b border-line px-1 py-2.5 last:border-b-0 hover:bg-page">
          <Icon name="message-square" color="#62748E" />
          <span class="flex min-w-0 flex-1 flex-col">
            <span class="truncate text-base text-ink">{ch.title}</span>
            <span class="truncate text-[14.5px] text-muted">{ch.line}</span>
          </span>
          <span class="text-[14.5px] text-muted">{ch.day}</span>
        </a>
      ))}
    </section>
  );
}

// The report panel opens in its slot, over the chat (?report= opens one as the page loads).
function ChatView({ view, report }: { view: ChatViewData; report?: string | null }) {
  return (
    <div class="relative flex min-h-0 flex-1 flex-col">
      <ReportPanelSlot open={report ?? null} />
      <div class="min-h-0 flex-1 overflow-y-auto">
        <div class="mx-auto flex w-[720px] max-w-full flex-col gap-4 px-6 py-8">
          <ChatMessages view={view} />
        </div>
      </div>
      <div class="mx-auto w-[720px] max-w-full px-6 pb-6">
        <MessageBox chat={view.id} autofocus placeholder={placeholderOf(view)} />
      </div>
    </div>
  );
}

// A chat as Home draws it: its messages, plans and, in a report chat, its runs.
async function viewOf(c: Ctx, d: Deps, chatId: string): Promise<ChatViewData | null> {
  const co = company(c);
  const view = await d.sql.begin((tx) => chatView(tx, who(c, d), chatId, { timeZone: co.timeZone })).catch((e) => (e instanceof KernelError ? null : Promise.reject(e)));
  if (view?.kind === "report") view.reports = (await reportsForChat(d.sql, who(c, d), chatId)).reports;
  return view;
}

function ChatsTable({ chats }: { chats: (ChatRow | FoundChat)[] }) {
  return (
    <div id="chats">
      <Grid label="Chats">
        <thead>
          <tr>
            <th class="w-10 !border-r-0 !px-0" />
            {/* Each header with its icon, as T1's tables have them. */}
            <Head icon="message-circle">Chat</Head>
            <Head icon="sparkles">What it did</Head>
            <Head icon="layout-grid">Apps</Head>
            <Head icon="clock">Last message</Head>
          </tr>
        </thead>
        <tbody>
          {chats.map((ch) => (
            <tr class={ROW}>
              <td class="w-10 !border-r-0 !px-0" />
              <td class="max-w-[420px] truncate">
                <a href={ch.href} class="font-medium text-ink hover:underline">
                  {ch.title}
                </a>
                {"match" in ch && ch.match ? (
                  <div class="truncate text-[13.5px] text-muted">
                    {ch.match.map((p) => (p.bold ? <b class="font-semibold text-ink">{p.text}</b> : p.text))}
                  </div>
                ) : null}
              </td>
              <td>{ch.did}</td>
              <td class="text-nav">{ch.apps.join(", ")}</td>
              <td class="text-muted">{ch.when}</td>
            </tr>
          ))}
        </tbody>
      </Grid>
    </div>
  );
}

// Home opened from an app's ⋯ menu (?import=app&sheet=…, N2): the app and sheet named, when the person may add rows
// to that sheet; the kernel checks again when the file is imported.
async function importInto(c: Ctx, d: Deps): Promise<{ app: string; sheet: string; name: string } | null> {
  const key = c.req.query("import");
  const sheetId = c.req.query("sheet");
  if (!key || !sheetId) return null;
  return asPerson(d.sql, company(c).address, person(c).id, d.now(), async (call) => {
    const app = (await appsFor(call)).find((a) => a.key === key);
    const sheet = app?.file.sheets.find((s) => s.id === sheetId && s.kind !== "lines");
    if (!app || !sheet || !(await canAtAll(call, app, sheet, "add"))) return null;
    return { app: app.key, sheet: sheet.id, name: `${app.file.name} › ${sheet.name}` };
  });
}

export const homeRoutes: RouteDef[] = [
  {
    method: "get",
    path: "/home",
    access: "person",
    handle: async (c, d) => {
      const co = company(c);
      const me = person(c);
      // Until setup is done, an admin's Home is setup (2b–2e), as in Bike 1.
      if (me.admin && !(await setupDone(d.sql, co.address))) return c.redirect("/setup", 303);
      const shell = await shellFor(c, d);
      const chatId = c.req.query("chat");
      if (chatId) {
        const view = await viewOf(c, d, chatId);
        if (!view) return c.notFound();
        const read = await d.sql.begin((tx) => readChat(tx, who(c, d), chatId));
        const title = read.chat.title ?? read.messages.find((m) => m.from === "person")?.text.slice(0, 60) ?? "Chat";
        return c.html(
          <Shell shell={shell} title={title}>
            <TopBar title={title} icon={<SystemIcon page="chats" />} parent={{ label: "Chats", href: "/chats" }} />
            <ChatView view={view} report={c.req.query("report") ?? null} />
          </Shell>,
        );
      }
      const into = me.admin ? await importInto(c, d) : null;
      const [actions, chats] = await Promise.all([actionsFor(c, d, shell.apps), d.sql.begin((tx) => listChats(tx, who(c, d), { limit: 5, timeZone: co.timeZone }))]);
      // An admin with no apps yet is asked what to run first (developer notes §3), as in Bike 1.
      const heading = me.admin && !shell.apps.length ? `What should Bike run for you next, ${firstName(me.name)}?` : me.admin ? dailyHeading(me.id, dayIn(d.now(), co.timeZone), firstName(me.name), co.shortName) : `Good ${partOfDay(d.now(), co.timeZone)}, ${firstName(me.name)}`;
      return c.html(
        <Shell shell={shell} title="Home">
          <TopBar title="Home" icon={<SystemIcon page="home" />} />
          <div class="min-h-0 flex-1 overflow-y-auto">
            <section class={cn("mx-auto flex w-[720px] max-w-full flex-col items-center gap-6 px-6 pb-10", chats.length || actions.length > 4 ? "mt-[8vh]" : "mt-[18vh]")}>
              <h2 class="m-0 text-center text-[28px] font-semibold tracking-[-0.02em]">{heading}</h2>
              <MessageBox autofocus typed={c.req.query("ask") ?? ""} into={into} note={!into} placeholder={into ? `Attach the spreadsheet to import into ${into.name}…` : undefined} />
              <DoItYourself actions={actions} />
              <RecentChats chats={chats} />
            </section>
          </div>
        </Shell>,
      );
    },
  },
  {
    // A message from Home starts a chat; one from a chat adds to it, with any files attached. An admin's message is
    // answered by Bike (a plan, a report, an import); the chat opens on Home and shows the reply as it is worked on.
    method: "post",
    path: "/home/chat",
    access: "person",
    partOf: "/home",
    handle: async (c, d) => {
      const form = await c.req.parseBody({ all: true });
      const text = typeof form.text === "string" ? form.text : "";
      const chat = typeof form.chat === "string" ? form.chat : "";
      const files = ([] as unknown[]).concat(form.files ?? []).filter((f): f is File => f instanceof File && f.size > 0);
      if (!text.trim() && !files.length) return c.redirect(chat ? `/home?chat=${encodeURIComponent(chat)}` : "/home", 303);
      const id = await d.sql
        .begin(async (tx) => {
          const ids = [];
          for (const f of files.slice(0, 5)) ids.push((await saveFile(tx, who(c, d), { name: f.name, body: new Uint8Array(await f.arrayBuffer()) })).id);
          const into = !chat && typeof form.into === "string" && form.into ? form.into : undefined;
          const intoSheet = into && typeof form.intoSheet === "string" && form.intoSheet ? form.intoSheet : undefined;
          return (await send(tx, who(c, d), chat || null, text, ids, into, intoSheet, { update: !chat && form.as === "update" })).chatId;
        })
        .catch((e) => (e instanceof KernelError ? null : Promise.reject(e)));
      if (!id) return c.notFound();
      return c.redirect(`/home?chat=${id}`, 303);
    },
  },
  {
    // Apply on an update note's preview (H1): the changes ticked, written as the person in one change set.
    method: "post",
    path: "/home/chat/update",
    access: "person",
    partOf: "/home",
    handle: async (c, d) => {
      const form = await c.req.parseBody({ all: true });
      const chat = String(form.chat ?? "");
      const keep = ([] as unknown[]).concat(form.keep ?? []).map(Number);
      await applyUpdates(d.sql, who(c, d), chat, String(form.message ?? ""), keep).catch((e) => (e instanceof KernelError ? null : Promise.reject(e)));
      return c.redirect(`/home?chat=${encodeURIComponent(chat)}`, 303);
    },
  },
  {
    // The chat's messages again, while a reply is worked on (polled every second).
    method: "get",
    path: "/home/chat/view",
    access: "person",
    partOf: "/home",
    handle: async (c, d) => {
      const view = await viewOf(c, d, c.req.query("chat") ?? "");
      if (!view) return c.notFound();
      return c.html(<ChatMessages view={view} />);
    },
  },
  {
    // Create (5h, 5j) or Go ahead without it (5l): the click is the admin's message; the worker applies the plan.
    method: "post",
    path: "/home/chat/create",
    access: "person",
    partOf: "/home",
    handle: async (c, d) => {
      const form = await c.req.parseBody();
      const chat = String(form.chat ?? "");
      const label = String(form.label ?? "Create");
      await d.sql
        .begin(async (tx) => {
          const view = await chatView(tx, who(c, d), chat);
          const plan = view.plans[String(form.plan ?? "")];
          if (!plan || plan.status !== "waiting") throw new KernelError("That plan has been replaced or created.");
          await create(tx, who(c, d), chat, plan.id, label, { withImport: !!plan.import, withoutRestructure: label === "Go ahead without it" });
        })
        .catch((e) => (e instanceof KernelError ? null : Promise.reject(e)));
      return c.redirect(`/home?chat=${encodeURIComponent(chat)}`, 303);
    },
  },
  {
    // A button in Bike's reply: an answer to its question sent back as a message, Build all (4c), or the build's one
    // question answered (4c–4d). Each click is the person's message.
    method: "post",
    path: "/home/chat/act",
    access: "person",
    partOf: "/home",
    handle: async (c, d) => {
      const form = await c.req.parseBody();
      const chat = String(form.chat ?? "");
      const [action = "", ...rest] = String(form.act ?? "").split("|");
      const label = rest.join("|");
      await d.sql
        .begin(async (tx) => {
          if (action === "build") return void (await startBuild(tx, who(c, d), chat, label || "Build all"));
          if (action.startsWith("answer:")) return void (await answerBuild(tx, who(c, d), chat, Number(action.slice(7))));
          await send(tx, who(c, d), chat, label, []);
        })
        .catch((e) => (e instanceof KernelError ? null : Promise.reject(e)));
      return c.redirect(`/home?chat=${encodeURIComponent(chat)}`, 303);
    },
  },
  {
    // Import N rows (5i), or add a choice the file uses that the app doesn't have (S3): done now, in one transaction.
    method: "post",
    path: "/home/chat/import",
    access: "person",
    partOf: "/home",
    handle: async (c, d) => {
      const form = await c.req.parseBody();
      const chat = String(form.chat ?? "");
      await building(d.sql).begin((tx) => importNow(tx, who(c, d), chat, String(form.message ?? ""), String(form.label ?? "Import"))).catch((e) => (e instanceof KernelError ? null : Promise.reject(e)));
      return c.redirect(`/home?chat=${encodeURIComponent(chat)}`, 303);
    },
  },
  {
    method: "post",
    path: "/home/chat/choices",
    access: "person",
    partOf: "/home",
    handle: async (c, d) => {
      const form = await c.req.parseBody();
      const chat = String(form.chat ?? "");
      const column = String(form.column ?? "");
      await building(d.sql).begin((tx) => addChoicesNow(tx, who(c, d), chat, String(form.message ?? ""), column, `Add the missing choices to ${column}`)).catch((e) => (e instanceof KernelError ? null : Promise.reject(e)));
      return c.redirect(`/home?chat=${encodeURIComponent(chat)}`, 303);
    },
  },
  {
    // 12b: every conversation with Bike, what it did and which apps it touched; only its author sees it.
    method: "get",
    path: "/chats",
    access: "person",
    handle: async (c, d) => {
      const co = company(c);
      const shell = await shellFor(c, d);
      // ?q= opens with the search done (m33-f), as the search leaves it in the address.
      const q = (c.req.query("q") ?? "").trim();
      const all = await d.sql.begin((tx) => listChats(tx, who(c, d), { timeZone: co.timeZone }));
      const chats = q ? await d.sql.begin((tx) => searchChats(tx, who(c, d), q, { timeZone: co.timeZone })) : all;
      return c.html(
        <Shell shell={shell} title="Chats">
          <TopBar title="Chats" icon={<SystemIcon page="chats" />} />
          <div class="min-h-0 flex-1 overflow-auto">
            <div class={TOOLBAR}>
              <label class="inline-flex h-7 w-64 shrink-0 items-center gap-3 rounded-[6px] px-2 text-[14.5px] text-muted hover:bg-active-nav focus-within:text-ink focus-within:ring-1 focus-within:ring-line" x-data={`{ q: ${JSON.stringify(q)} }`}>
                <Icon name="search" size={16} />
                <input type="search" name="q" value={q} x-model="q" x-ref="q" aria-label="Search chats" placeholder="Search" autocomplete="off" class="min-w-0 flex-1 bg-transparent outline-none placeholder:text-muted" hx-get="/chats/search" hx-trigger="input changed delay:250ms, search" hx-target="#chats" hx-swap="outerHTML" />
                <button type="button" aria-label="Clear the search" x-show="q" x-cloak class="inline-flex cursor-pointer text-muted hover:text-ink" {...{ "@click": "q = ''; $nextTick(() => htmx.trigger($refs.q, 'search'))" }}>
                  <Icon name="x" size={14} strokeWidth={2} />
                </button>
              </label>
              <span class="ml-2 text-[14.5px] text-muted">
                Your {all.length} {all.length === 1 ? "conversation" : "conversations"} with Bike. Only you see them.
              </span>
            </div>
            <ChatsTable chats={chats} />
          </div>
        </Shell>,
      );
    },
  },
  {
    method: "get",
    path: "/chats/search",
    access: "person",
    partOf: "/chats",
    handle: async (c, d) => {
      const co = company(c);
      const q = c.req.query("q") ?? "";
      const chats = await d.sql.begin((tx) => (q.trim() ? searchChats(tx, who(c, d), q, { timeZone: co.timeZone }) : listChats(tx, who(c, d), { timeZone: co.timeZone })));
      // The address keeps the search, so it can be shared and opened again (m33-f).
      c.header("HX-Replace-Url", q.trim() ? `/chats?q=${encodeURIComponent(q.trim())}` : "/chats");
      return c.html(<ChatsTable chats={chats} />);
    },
  },
];
