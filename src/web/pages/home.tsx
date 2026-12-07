// Home and Chats (F9, screens 3a, 3a1, 12a, 12b), with tasks through chat for every person (decided Dec 6): anyone
// can write to Bike from Home, and each conversation is kept as a chat only its author sees. Home shows the message
// box, the forms the person may fill (Do it yourself) and their recent chats; a chat opens on Home. Bike's answers
// come with the AI paths (F16); what a chat asks for is done through the kernel with the person's own access.
import type { Sheet } from "../../appfile/file.ts";
import { canAtAll } from "../../kernel/call.ts";
import { listChats, searchChats, dateLines, type ChatRow, type FoundChat } from "../../kernel/chat-list.ts";
import { addMessage, readChat, startChat, type Message } from "../../kernel/chats.ts";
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
    <form method="post" action="/home/chat" class="flex w-full flex-col gap-2 rounded-[12px] border border-line bg-white p-3 shadow-[0_2px_8px_rgba(15,23,43,.06)] focus-within:border-primary-border">
      {chat ? <input type="hidden" name="chat" value={chat} /> : null}
      <textarea
        name="text"
        rows={2}
        required
        aria-label="Message to Bike"
        placeholder="Ask about your data, or describe what you need…"
        autofocus={autofocus}
        class="field-sizing-content max-h-60 min-h-12 w-full resize-none bg-transparent px-1 text-base outline-none placeholder:text-muted"
        {...{ "@keydown.enter": "if (!$event.shiftKey && !$event.isComposing) { $event.preventDefault(); $el.value.trim() && $el.form.requestSubmit() }" }}
        x-data
      />
      <div class="flex justify-end">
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

function ChatMessage({ m, line }: { m: Message; line?: string }) {
  return (
    <>
      {line ? <div class="text-center text-[13.5px] text-muted">{line}</div> : null}
      {m.from === "person" ? (
        <div class="ml-auto max-w-[80%] rounded-[12px] bg-fill px-3.5 py-2 text-base whitespace-pre-wrap">{m.text}</div>
      ) : (
        <div class="max-w-full text-base whitespace-pre-wrap">{m.text}</div>
      )}
    </>
  );
}

function ChatView({ messages, lines, chatId }: { messages: Message[]; lines: Record<string, string>; chatId: string }) {
  return (
    <div class="flex min-h-0 flex-1 flex-col">
      <div class="min-h-0 flex-1 overflow-y-auto">
        <div class="mx-auto flex w-[720px] max-w-full flex-col gap-4 px-6 py-8">
          {messages.map((m) => (
            <ChatMessage m={m} {...(lines[m.id] ? { line: lines[m.id] } : {})} />
          ))}
        </div>
      </div>
      <div class="mx-auto w-[720px] max-w-full px-6 pb-6">
        <MessageBox chat={chatId} autofocus />
      </div>
    </div>
  );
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
        const read = await d.sql.begin((tx) => readChat(tx, who(c, d), chatId)).catch((e) => (e instanceof KernelError ? null : Promise.reject(e)));
        if (!read) return c.notFound();
        const title = read.chat.title ?? read.messages.find((m) => m.from === "person")?.text.slice(0, 60) ?? "Chat";
        return c.html(
          <Shell shell={shell} title={title}>
            <TopBar title={title} icon={<SystemIcon page="chats" />} parent={{ label: "Chats", href: "/chats" }} />
            <ChatView messages={read.messages} lines={dateLines(read.messages, co.timeZone, d.now())} chatId={read.chat.id} />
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
    // A message from Home starts a chat; one from a chat adds to it. Either way the chat opens on Home.
    method: "post",
    path: "/home/chat",
    access: "person",
    partOf: "/home",
    handle: async (c, d) => {
      const form = await c.req.parseBody();
      const text = typeof form.text === "string" ? form.text : "";
      const chat = typeof form.chat === "string" ? form.chat : "";
      if (!text.trim()) return c.redirect(chat ? `/home?chat=${encodeURIComponent(chat)}` : "/home", 303);
      const id = await d.sql
        .begin(async (tx) => {
          if (chat) return (await addMessage(tx, who(c, d), chat, { from: "person", text }), chat);
          return (await startChat(tx, who(c, d), "task", { text })).chatId;
        })
        .catch((e) => (e instanceof KernelError ? null : Promise.reject(e)));
      if (!id) return c.notFound();
      return c.redirect(`/home?chat=${id}`, 303);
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
