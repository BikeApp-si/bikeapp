// Home and Chats (F9, screens 3a, 3a1, 12a, 12b), with tasks through chat for every person (decided Dec 6): anyone
// can write to Bike from Home, and each conversation is kept as a chat only its author sees. Home shows the message
// box, the forms the person may fill (Do it yourself) and their recent chats; a chat opens on Home. Bike's answers
// come with the AI paths (F16); what a chat asks for is done through the kernel with the person's own access.
import type { Sheet } from "../../appfile/file.ts";
import { canAtAll } from "../../kernel/call.ts";
import { listChats, searchChats, type ChatRow, type FoundChat } from "../../kernel/chat-list.ts";
import { readChat } from "../../kernel/chats.ts";
// F16 plans and chat: Bike answers in a chat (src/chat/).
import { ChatMessages } from "../../chat/chat-view.tsx";
import { saveFile } from "../../chat/files.ts";
import { reportsForChat } from "../../chat/report-view.tsx";
import { answerBuild, startBuild } from "../../chat/build.ts";
import { addChoicesNow, create, importNow, send } from "../../chat/send.ts";
import { chatView, type ChatView as ChatViewData } from "../../chat/view.ts";
import { KernelError } from "../../kernel/company.ts";
import { appsFor, asPerson } from "../../kernel/reads.ts";
import { dayIn } from "../../lib/format.ts";
import { dailyHeading, firstName, partOfDay } from "../../lib/greeting.ts";
import { Icon, SystemIcon } from "../icons.tsx";
import { cn, Shell, TopBar, type ShellApp } from "../kit.tsx";
import { company, person, type Ctx, type Deps, type RouteDef } from "../routes.ts";
import { Grid, ROW, TOOLBAR } from "../table/grid.tsx";
import { shellFor } from "./frame.tsx";

export type Action = { label: string; app: string; icon: string; color: string; href: string };

const who = (c: Ctx, d: Deps) => ({ company: company(c).address, person: person(c).id, now: d.now() });

// Do it yourself: a form for each sheet the person may add to, in sidebar order.
async function actionsFor(c: Ctx, d: Deps, apps: ShellApp[]): Promise<Action[]> {
  return asPerson(d.sql, company(c).address, person(c).id, d.now(), async (call) => {
    const out: Action[] = [];
    for (const app of await appsFor(call)) {
      const shown = apps.find((a) => a.id === app.key);
      for (const sheet of app.file.sheets.filter((s: Sheet) => !s.parentSheet))
        if (await canAtAll(call, app, sheet, "add"))
          out.push({ label: sheet.addAction ?? `New ${sheet.row?.one ?? "row"}`, app: app.file.name, icon: app.file.icon, color: shown?.color ?? "currentColor", href: `/a/${app.key}?sheet=${sheet.id}&new=1` });
    }
    return out;
  });
}

// The message box: Enter sends, Shift+Enter is a new line; it grows with what is typed.
function MessageBox({ chat, autofocus }: { chat?: string; autofocus?: boolean }) {
  return (
    <form method="post" action="/home/chat" enctype="multipart/form-data" class="flex w-full flex-col gap-2 rounded-[12px] border border-line bg-white p-3 shadow-[0_2px_8px_rgba(15,23,43,.06)] focus-within:border-primary-border">
      {chat ? <input type="hidden" name="chat" value={chat} /> : null}
      <textarea
        name="text"
        rows={2}
        aria-label="Message to Bike"
        placeholder="Ask about your data, or describe what you need…"
        autofocus={autofocus}
        class="field-sizing-content max-h-60 min-h-12 w-full resize-none bg-transparent px-1 text-base outline-none placeholder:text-muted"
        {...{ "@keydown.enter": "if (!$event.shiftKey && !$event.isComposing) { $event.preventDefault(); $el.value.trim() && $el.form.requestSubmit() }" }}
        x-data
      />
      <div class="flex items-center justify-between">
        <label class="inline-flex size-8 cursor-pointer items-center justify-center rounded-[8px] text-muted hover:bg-page" aria-label="Attach files">
          <Icon name="paperclip" size={16} />
          <input type="file" name="files" multiple class="hidden" accept=".pdf,.docx,.md,.csv,.xlsx,.zip,.png,.jpg,.jpeg" />
        </label>
        <button type="submit" aria-label="Send" class="inline-flex size-8 cursor-pointer items-center justify-center rounded-[8px] bg-primary text-white hover:bg-primary-hover">
          <Icon name="arrow-right" size={16} />
        </button>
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

function ChatView({ view }: { view: ChatViewData }) {
  return (
    <div class="flex min-h-0 flex-1 flex-col">
      <div class="min-h-0 flex-1 overflow-y-auto">
        <div class="mx-auto flex w-[720px] max-w-full flex-col gap-4 px-6 py-8">
          <ChatMessages view={view} />
        </div>
      </div>
      <div class="mx-auto w-[720px] max-w-full px-6 pb-6">
        <MessageBox chat={view.id} autofocus />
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
            <th>Chat</th>
            <th>What it did</th>
            <th>Apps</th>
            <th>Last message</th>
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

export const homeRoutes: RouteDef[] = [
  {
    method: "get",
    path: "/home",
    access: "person",
    handle: async (c, d) => {
      const co = company(c);
      const me = person(c);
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
            <ChatView view={view} />
          </Shell>,
        );
      }
      const [actions, chats] = await Promise.all([actionsFor(c, d, shell.apps), d.sql.begin((tx) => listChats(tx, who(c, d), { limit: 5, timeZone: co.timeZone }))]);
      const heading = me.admin ? dailyHeading(me.id, dayIn(d.now(), co.timeZone), firstName(me.name), co.shortName) : `Good ${partOfDay(d.now(), co.timeZone)}, ${firstName(me.name)}`;
      return c.html(
        <Shell shell={shell} title="Home">
          <TopBar title="Home" icon={<SystemIcon page="home" />} />
          <div class="min-h-0 flex-1 overflow-y-auto">
            <section class={cn("mx-auto flex w-[720px] max-w-full flex-col items-center gap-6 px-6 pb-10", chats.length || actions.length > 4 ? "mt-[8vh]" : "mt-[18vh]")}>
              <h2 class="m-0 text-center text-[28px] font-semibold tracking-[-0.02em]">{heading}</h2>
              <MessageBox autofocus />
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
          return (await send(tx, who(c, d), chat || null, text, ids)).chatId;
        })
        .catch((e) => (e instanceof KernelError ? null : Promise.reject(e)));
      if (!id) return c.notFound();
      return c.redirect(`/home?chat=${id}`, 303);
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
      await d.sql.begin((tx) => importNow(tx, who(c, d), chat, String(form.message ?? ""), String(form.label ?? "Import"))).catch((e) => (e instanceof KernelError ? null : Promise.reject(e)));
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
      await d.sql.begin((tx) => addChoicesNow(tx, who(c, d), chat, String(form.message ?? ""), column, `Add the missing choices to ${column}`)).catch((e) => (e instanceof KernelError ? null : Promise.reject(e)));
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
      const chats = await d.sql.begin((tx) => listChats(tx, who(c, d), { timeZone: co.timeZone }));
      return c.html(
        <Shell shell={shell} title="Chats">
          <TopBar title="Chats" icon={<SystemIcon page="chats" />} />
          <div class="min-h-0 flex-1 overflow-auto">
            <div class={TOOLBAR}>
              <label class="inline-flex h-7 w-64 shrink-0 items-center gap-3 rounded-[6px] px-2 text-[14.5px] text-muted hover:bg-active-nav focus-within:text-ink focus-within:ring-1 focus-within:ring-line">
                <Icon name="search" size={16} />
                <input type="search" name="q" aria-label="Search chats" placeholder="Search" autocomplete="off" class="min-w-0 flex-1 bg-transparent outline-none placeholder:text-muted" hx-get="/chats/search" hx-trigger="input changed delay:250ms, search" hx-target="#chats" hx-swap="outerHTML" />
              </label>
              <span class="ml-2 text-[14.5px] text-muted">
                Your {chats.length} {chats.length === 1 ? "conversation" : "conversations"} with Bike. Only you see them.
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
      return c.html(<ChatsTable chats={chats} />);
    },
  },
];
