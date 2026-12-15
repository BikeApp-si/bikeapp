// The page kit (F8): the parts every page is made of, as Bike 1's screens draw them. Pages use only these, so a
// look changes in one place; /gallery shows each of them live. Drawn on the server; HTMX swaps parts, Alpine opens
// menus, and the few scripts are small and split by feature.
import type { Child } from "hono/jsx";
import { SIDEBAR_ACTIVE, SIDEBAR_BG, SIDEBAR_HOVER, TOP_BAR_BG } from "../lib/chrome.ts";
import { Icon, SystemIcon } from "./icons.tsx";
import { siteLinks } from "./site-links.ts";

export const cn = (...parts: (string | false | null | undefined)[]) => parts.filter(Boolean).join(" ");

// The whole document. scripts: the feature scripts this page needs (from /assets).
// icon: the browser tab's icon, when it isn't Bike's B (a company's logo on its sign-in pages).
export function Document({ title, children, scripts = [], icon }: { title: string; children?: Child; scripts?: string[]; icon?: string }) {
  return (
    <html lang="en">
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <title>{title}</title>
        {icon ? (
          <link rel="icon" href={icon} />
        ) : (
          <>
            {/* Bike's B as the tab and bookmark icon, on every address (web/brand-routes.ts). */}
            <link rel="icon" href="/favicon.ico" sizes="any" />
            <link rel="icon" href="/icon.svg" type="image/svg+xml" />
          </>
        )}
        <link rel="apple-touch-icon" href="/apple-icon.png" />
        <link rel="stylesheet" href="/assets/app.css" />
        <script src="/assets/htmx.min.js" defer></script>
        <script src="/assets/alpine.min.js" defer></script>
        {scripts.map((s) => (
          <script src={`/assets/${s}`} defer></script>
        ))}
      </head>
      <body class="font-sans text-ink">{children}</body>
    </html>
  );
}

// Bike's B, in the primary blue.
export const BIKE_B =
  "M24.2 48.9 19.2 56.2 14.6 63.8 13.7 66.3 13.4 69 13.7 70.7 14.2 72.4 15.6 74.7 16.9 75.9 18.3 76.9 19.9 77.6 22.6 78.1 24.3 78 26 77.6 27.7 76.9 29.1 75.9 30.4 74.6 36.3 65.8 41.7 58.7 47.4 52 53.1 46.3 58.4 41.6 63.4 37.9 68.7 34.6 74.2 31.7 81.5 28.6 90 26.1 94.4 25.2 99.6 24.3 104.1 23.9 107.6 23.7 110.3 23.9 112.9 24.3 114.6 24.9 116.2 25.7 117.6 26.7 119.4 28.7 120.3 30.2 121.3 32.7 121.5 34.4 121.5 37.1 120.9 39.7 120 42.2 118.8 44.6 116.9 47.6 114.7 50.3 112.2 52.8 108 56.2 103.4 58.8 97.7 61.1 86.7 64.7 84.2 65.8 82.8 66.8 81.6 68.1 80.6 69.6 79.9 71.2 79.5 73 79.5 74.7 79.7 76.5 80.7 79 82.2 81.1 83.6 82.3 85.1 83.2 86.8 83.8 89.4 84.2 92 83.8 103.9 80.1 111.4 77.3 114.9 76.8 118.4 77 121 77.8 122.5 78.7 123.1 79.3 123.6 80.1 124.3 81.7 124.6 83.5 124.6 86.1 123.9 90.5 123 93 121.9 95.4 119 99.9 116.3 103.4 113.3 106.7 106.5 113.7 99.1 120 92.5 124.6 88.6 126.8 85.4 128.3 82.1 129.6 78.7 130.7 75.3 131.4 71.7 131.8 68.2 131.9 65.5 131.7 62.9 131.1 61.3 130.5 59.8 129.5 57.8 127.7 56.8 126.3 55.6 123.9 54.7 121.4 54.2 118.8 53.9 116.1 53.9 112.6 54.5 106.4 55.9 99.4 58 92.6 61.4 84.4 66.4 75 72.1 66.1 81.4 53 82.2 51.4 82.8 48.8 82.6 47.1 82 45.4 80.9 44 79.6 42.9 78 42.1 75.3 41.8 72.8 42.5 70.7 44.1 60.8 56.7 54.4 65.2 49.3 72.5 45.2 79.3 42.2 84.8 39.6 90.4 37.4 96.2 35.5 102.2 34.2 108.2 33.4 113.5 33.1 118.8 33.3 123.3 34.1 128.5 35.2 132.8 36.9 136.9 39.1 140.8 41.7 144.4 44.7 147.6 48.2 150.4 52 152.7 56.9 154.7 62.1 156 68.2 156.8 74.5 156.8 80.6 156.2 86.7 155 92.6 153.1 99.2 150.2 104.6 147.2 110.5 143.3 116.1 138.9 122 133.5 128 127 133.7 120.2 137.8 114.4 141.3 108.2 142.8 105 144.1 101.7 145.1 98.3 145.9 94.8 146.4 91.3 146.6 87.7 146.5 84.2 146.1 80.7 145.4 77.2 144.6 74.7 143.5 72.2 141.8 69.1 140.3 66.9 138.5 64.9 136.5 63.1 133.7 61 133.2 60.3 133.4 59.4 136.3 55 138.4 51 139.7 47.7 140.8 44.4 141.6 40.9 142 37.4 142 33.8 141.7 30.3 140.7 26 139.5 22.6 137.9 19.4 135.9 16.5 133.7 13.7 130.5 10.6 127.6 8.5 124.6 6.8 119.6 4.8 114.4 3.6 108.2 3.1 102 3.3 93.2 4.4 85.4 6 77.7 8.2 70.2 10.9 63.8 13.9 56.8 17.8 50.9 21.8 45.3 26.1 39.3 31.5 34.4 36.6 29.1 42.6Z";

export function BikeMark({ size = 40 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 160 160" role="img" aria-label="Bike">
      <path fill="#1E90FF" fill-rule="evenodd" d={BIKE_B} />
    </svg>
  );
}

// Inputs and buttons as the screens draw them (36 px high, 6 px radius).
export const inputClass =
  "h-9 w-full rounded-[6px] border border-line bg-white px-3 text-base text-[#09090B] shadow-[0_1px_2px_rgba(0,0,0,.05)] outline-none focus:border-primary focus:shadow-[0_0_0_3px_#DCEEFF]";
export const linkClass = "text-primary-deep underline decoration-primary-border underline-offset-[3px] hover:decoration-primary-deep";

export function Field({ label, hint, children }: { label: string; hint?: string; children?: Child }) {
  return (
    <label class="flex flex-col gap-1.5 text-[15px] text-muted">
      {label}
      {children}
      {hint ? <span class="text-[13.5px] text-muted">{hint}</span> : null}
    </label>
  );
}

type ButtonProps = { type?: "submit" | "button"; name?: string; value?: string; disabled?: boolean; class?: string; children?: Child; formnovalidate?: boolean } & Record<string, unknown>;

export function PrimaryButton({ class: extra, children, type = "submit", ...props }: ButtonProps) {
  return (
    <button
      type={type}
      {...props}
      class={cn(
        "h-9 w-full cursor-pointer rounded-[6px] bg-primary text-base font-medium text-white shadow-[0_1px_2px_rgba(15,92,168,.25)] hover:bg-primary-hover disabled:cursor-default disabled:opacity-45 disabled:hover:bg-primary",
        extra,
      )}
    >
      {children}
    </button>
  );
}

// A plain button: white with a line, for second actions.
export function Button({ class: extra, children, type = "button", ...props }: ButtonProps) {
  return (
    <button type={type} {...props} class={cn("inline-flex h-9 cursor-pointer items-center gap-2 rounded-[6px] border border-line bg-white px-3 text-[15px] font-medium text-ink hover:bg-fill", extra)}>
      {children}
    </button>
  );
}

// A button that reads as a link (Send a new code).
export function LinkButton({ children, ...props }: ButtonProps) {
  return (
    <button type="submit" {...props} class={cn(linkClass, "cursor-pointer")}>
      {children}
    </button>
  );
}

export const Divider = () => <div class="h-px bg-line" />;

export function ErrorText({ children, class: extra }: { children?: Child; class?: string }) {
  return <p class={cn("m-0 text-center text-[15px] text-danger", extra)}>{children}</p>;
}

export function Muted({ children, class: extra }: { children?: Child; class?: string }) {
  return <p class={cn("m-0 text-center text-[15px] text-muted", extra)}>{children}</p>;
}

// The centred card of 1a–1d, the root sign-in and the not-found and error cards.
export function AuthPage({ width, children }: { width: 380 | 400 | 420 | 520; children?: Child }) {
  return (
    <main class="flex min-h-screen flex-col items-center justify-center bg-white px-4 py-10 text-[#09090B]">
      <section style={`width:${width}px`} class="flex max-w-full flex-col gap-4 rounded-[12px] border border-line bg-white p-8">
        {children}
      </section>
      {/* The edition's links below the card (hosted: Security, Privacy, Terms on the root address). */}
      {siteLinks().authFooter().length ? (
        <footer class="flex gap-4 pt-6 text-[15px] text-muted">
          {siteLinks().authFooter().map((l) => (
            <a href={l.href}>{l.label}</a>
          ))}
        </footer>
      ) : null}
    </main>
  );
}

// logo: the company's own logo in place of Bike's B, once an admin has uploaded one.
export function AuthHeading({ title, children, logo }: { title: string; children?: Child; logo?: { src: string; alt: string } }) {
  return (
    <div class="flex flex-col items-center gap-3 text-center">
      {logo ? <img src={logo.src} alt={logo.alt} class="h-10 max-w-[160px] object-contain" /> : <BikeMark size={40} />}
      <h1 class="m-0 text-[28px] font-semibold tracking-[-0.02em]">{title}</h1>
      {children ? <p class="m-0 text-base leading-normal text-muted">{children}</p> : null}
    </div>
  );
}

// A short message on the card: Page not found, Something went wrong, No workspace at this address.
export function MessageCard({ title, text, children }: { title: string; text: string; children?: Child }) {
  return (
    <AuthPage width={380}>
      <AuthHeading title={title}>{text}</AuthHeading>
      <div class="flex flex-col gap-3">{children}</div>
    </AuthPage>
  );
}

// A note under a form, with its icon (1c's “Letters and numbers…”).
export function Note({ icon, children }: { icon?: string; children?: Child }) {
  return (
    <div class="flex items-start gap-2.5 rounded-[8px] border border-line bg-page px-3 py-2.5 text-[13.5px] leading-normal text-muted">
      {icon ? (
        <span class="mt-[3px] shrink-0">
          <Icon name={icon} size={14} />
        </span>
      ) : null}
      <span>{children}</span>
    </div>
  );
}

// An address field with the domain after it (2a, the root sign-in).
export function AddressInput({ name, value, domain, attrs = {} }: { name: string; value?: string; domain: string; attrs?: Record<string, unknown> }) {
  return (
    <div class="flex items-center overflow-hidden rounded-[6px] border border-line focus-within:border-primary focus-within:shadow-[0_0_0_3px_#DCEEFF]">
      <input name={name} value={value ?? ""} required autocomplete="off" spellcheck={false} class={cn(inputClass, "flex-1 rounded-none border-none shadow-none focus:shadow-none")} {...attrs} />
      <span class="inline-flex items-center self-stretch border-l border-line bg-page px-3 text-base text-muted">.{domain}</span>
    </div>
  );
}

// The six code boxes of 1c, sent as `code` (scripts/code-boxes.js fills them; typing or pasting works).
export function CodeBoxes({ wrong }: { wrong?: boolean }) {
  const box = cn(
    "h-[52px] w-11 rounded-[6px] border bg-white text-center text-[28px] font-medium text-[#09090B] uppercase shadow-[0_1px_2px_rgba(0,0,0,.05)] outline-none",
    wrong ? "border-danger" : "border-line focus:border-primary focus:shadow-[0_0_0_3px_#DCEEFF]",
  );
  return (
    <div data-code-boxes class="flex justify-center gap-2">
      <input type="hidden" name="code" value="" />
      {[0, 1, 2, 3, 4, 5].map((i) => (
        <>
          {i === 3 ? <span class="h-0.5 w-3 self-center bg-line" /> : null}
          <input aria-label={`Character ${i + 1}`} inputmode="text" autocomplete={i === 0 ? "one-time-code" : "off"} autofocus={i === 0} maxlength={6} class={box} />
        </>
      ))}
    </div>
  );
}

// ---- The frame of every signed-in page: the sidebar and the top bar (T1). ----

export type ShellPerson = { name: string; email: string; admin: boolean; title?: string | null };
export type ShellApp = { id: string; name: string; icon: string; color: string; waiting: number };
// books: the person may see Accounts (an admin, an accountant or a viewer).
// credits: this month's AI credits, for an admin of the hosted service (the ring in the top block).
export type ShellProps = { company: string; peopleCount: number; person: ShellPerson; apps: ShellApp[]; toDo: number; path: string; books?: boolean; credits?: { left: number; total: number } | null };

function NavItem({ href, path, icon, label, count, bubble, plain }: { href: string; path: string; icon: Child; label: string; count?: number; bubble?: number; plain?: boolean }) {
  const active = !plain && (path === href || path.startsWith(`${href}/`));
  return (
    <a href={href} class={cn("flex h-9 items-center gap-2 rounded-[8px] px-2.5 text-[14.5px]", active ? cn(SIDEBAR_ACTIVE, "font-medium text-ink") : cn("text-nav", SIDEBAR_HOVER))} {...(active ? { "aria-current": "page" } : {})}>
      <span class="inline-flex text-icon">{icon}</span>
      <span class="flex-1">{label}</span>
      {count !== undefined ? <span class="text-muted">{count}</span> : null}
      {bubble ? (
        <span aria-label={`${bubble} waiting on you`} class="inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-primary px-[5px] text-[12px] font-semibold text-white">
          {bubble}
        </span>
      ) : null}
    </a>
  );
}

const Section = ({ children }: { children?: Child }) => <div class="flex h-9 items-end px-2 pb-2 text-[12.5px] font-medium text-muted">{children}</div>;

// The sidebar's list: Search (opens ⌘K's box), then the pages and apps with their bubbles. It draws itself again when
// something changes in the company (live updates), so a bubble counts at once.
export function SidebarNav({ peopleCount, person, apps, toDo, path, books }: ShellProps) {
  const admin = person.admin;
  return (
    <nav id="sidebar-nav" class="-mx-1 flex min-h-0 flex-1 flex-col overflow-y-auto px-1 *:shrink-0" hx-get={`/sidebar?path=${encodeURIComponent(path)}`} hx-trigger="bike:changed from:body, bike:row from:body, bike:table from:body" hx-swap="outerHTML">
      <button type="button" data-open-commands class={cn("flex h-9 w-full cursor-pointer items-center gap-2 rounded-[8px] px-2.5 text-left text-[14.5px] text-nav", SIDEBAR_HOVER)}>
        <span class="inline-flex text-icon">
          <SystemIcon page="search" />
        </span>
        <span class="flex-1">Search</span>
        <kbd class="font-sans text-[12px] text-muted">⌘K</kbd>
      </button>
        <NavItem href="/home" path={path} icon={<SystemIcon page="home" />} label="Home" />
        <NavItem href="/inbox" path={path} icon={<SystemIcon page="inbox" />} label="Inbox" bubble={toDo} />
        <NavItem href="/chats" path={path} icon={<SystemIcon page="chats" />} label="Chats" />
        {admin ? <NavItem href="/reports" path={path} icon={<SystemIcon page="reports" />} label="Reports" /> : null}
        {/* G3: everyone, for the dashboards shared with them; admins make them. */}
        <NavItem href="/dashboards" path={path} icon={<SystemIcon page="dashboards" />} label="Dashboards" />
        <Section>Apps</Section>
        {apps.map((a) => (
          <NavItem href={`/a/${a.id}`} path={path} icon={<Icon name={a.icon} color={a.color} />} label={a.name} bubble={a.waiting} />
        ))}
        {admin ? <NavItem href="/home" path={path} icon={<Icon name="plus" />} label="Add app" plain /> : null}
        <Section>Workspace</Section>
        <NavItem href="/people" path={path} icon={<SystemIcon page="people" />} label="People" count={peopleCount} />
        {books ? <NavItem href="/accounts" path={path} icon={<SystemIcon page="accounts" />} label="Accounts" /> : null}
        {admin ? (
          <>
            <NavItem href="/audit" path={path} icon={<SystemIcon page="audit" />} label="Audit log" />
            <NavItem href="/ontology" path={path} icon={<SystemIcon page="ontology" />} label="Ontology" />
            <NavItem href="/settings" path={path} icon={<SystemIcon page="settings" />} label="Settings" />
          </>
        ) : null}
        {/* Bike's docs, for everyone, in a new tab (e1-c). */}
        {siteLinks().docs() ? (
          <a href={siteLinks().docs()!} target="_blank" rel="noopener" class={cn("flex h-9 items-center gap-2 rounded-[8px] px-2.5 text-[14.5px] text-nav", SIDEBAR_HOVER)}>
            <span class="inline-flex text-icon">
              <Icon name="book-open" />
            </span>
            <span class="flex-1">Docs</span>
            <Icon name="external-link" size={13} class="text-muted" />
          </a>
        ) : null}
    </nav>
  );
}

// The AI credits remaining this month as a 24 px ring, red under a tenth, "AI" in its middle; only its 32 px square
// is a link, to the AI credits page.
export function CreditsRing({ left, total, path }: { left: number; total: number; path: string }) {
  const active = path === "/credits" || path.startsWith("/credits/");
  const share = total ? Math.max(0, Math.min(1, left / total)) : 0;
  const r = 10.5;
  const around = 2 * Math.PI * r;
  return (
    <a
      href="/credits"
      aria-label={`AI credits: ${left.toLocaleString("en-US")} of ${total.toLocaleString("en-US")} remaining this month`}
      class={cn("inline-flex size-8 shrink-0 items-center justify-center rounded-[8px] outline-none focus-visible:ring-2 focus-visible:ring-focus", active ? SIDEBAR_ACTIVE : SIDEBAR_HOVER)}
    >
      <svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24">
        <circle cx="12" cy="12" r={r} fill="none" stroke="#E3E6EA" stroke-width="2.5" />
        {share > 0 ? (
          <circle cx="12" cy="12" r={r} fill="none" stroke={share < 0.1 ? "#DC2626" : "#1E90FF"} stroke-width="2.5" stroke-linecap="round" stroke-dasharray={`${share * around} ${around}`} transform="rotate(-90 12 12)" />
        ) : null}
        <text x="12" y="12" text-anchor="middle" dominant-baseline="central" font-size="10" font-weight="600" fill="#0F172B">
          AI
        </text>
      </svg>
    </a>
  );
}

export function Sidebar({ company, peopleCount, person, apps, toDo, path, books, credits }: ShellProps) {
  const admin = person.admin;
  return (
    <aside class={cn("flex h-full w-[236px] shrink-0 flex-col px-2.5 pb-3", SIDEBAR_BG)}>
      <div class={cn("-mx-2.5 mb-2 flex h-14 shrink-0 items-center gap-2.5 border-b border-line px-[18px]", TOP_BAR_BG)}>
        <span class="inline-flex size-8 items-center justify-center rounded-[8px] bg-ink text-[15px] text-white">{company.trim().charAt(0).toUpperCase()}</span>
        <span class="flex min-w-0 flex-1 flex-col">
          <span class="truncate text-[15px] font-semibold text-ink">{company}</span>
          <span class="text-[12.5px] text-muted">
            bike · {peopleCount} {peopleCount === 1 ? "person" : "people"}
          </span>
        </span>
        {credits && person.admin ? <CreditsRing left={credits.left} total={credits.total} path={path} /> : null}
      </div>
      <SidebarNav {...{ company, peopleCount, person, apps, toDo, path, ...(books !== undefined ? { books } : {}) }} />
      {/* The name opens a menu above it: email, then Log out (developer notes §1). */}
      <div aria-hidden="true" class="-mx-2.5 mt-2 shrink-0 border-t border-line" />
      <div class="relative mt-1.5" x-data="{ open: false }" {...{ "@keydown.escape": "open = false", "@click.outside": "open = false" }}>
        <button type="button" {...{ "@click": "open = !open", ":aria-expanded": "open" }} aria-haspopup="menu" class="flex w-full shrink-0 cursor-pointer items-center gap-2.5 rounded-[8px] p-2 text-left outline-none hover:bg-[#EAEFF7] focus-visible:ring-2 focus-visible:ring-focus">
          <span class="inline-flex size-8 items-center justify-center rounded-[8px] bg-line text-[15px] font-medium text-ink">{person.name.trim().charAt(0).toUpperCase()}</span>
          <span class="flex min-w-0 flex-1 flex-col">
            <span class="truncate text-[14.5px] font-medium text-ink">{person.name}</span>
            <span class="truncate text-[12.5px] text-muted">{[person.title, admin ? "Admin" : null].filter(Boolean).join(" · ")}</span>
          </span>
        </button>
        <div x-cloak x-show="open" role="menu" class="absolute bottom-full left-0 mb-1 w-full rounded-[8px] border border-line bg-white p-1 shadow-[0_4px_16px_rgba(15,23,43,.08)]">
          <div class="truncate px-2.5 py-1.5 text-[12.5px] text-muted">{person.email}</div>
          <div class="-mx-1 my-1 h-px bg-line" />
          <form method="post" action="/logout">
            <button type="submit" role="menuitem" class="flex h-9 w-full cursor-pointer items-center gap-2 rounded-[6px] px-2.5 text-left text-[14.5px] text-nav hover:bg-fill">
              <Icon name="log-out" />
              Log out
            </button>
          </form>
        </div>
      </div>
    </aside>
  );
}

// The line across the top of every signed-in page: the page's icon and name, its actions on the right.
export function TopBar({ title, icon, parent, children }: { title: string; icon: Child; parent?: { label: string; href: string }; children?: Child }) {
  return (
    <div class={cn("flex h-14 shrink-0 items-center gap-2 border-b border-line pr-4 pl-3", TOP_BAR_BG)}>
      <span class="mr-1 inline-flex shrink-0 text-icon">{icon}</span>
      {parent ? (
        <>
          <a href={parent.href} class="shrink-0 text-[15px] text-muted hover:text-ink">
            {parent.label}
          </a>
          <span class="shrink-0 text-[15px] text-[#90A1B9]">/</span>
        </>
      ) : null}
      <h1 class="m-0 min-w-0 flex-1 truncate text-[15px] font-medium text-ink">{title}</h1>
      {children}
    </div>
  );
}

// A signed-in page: the sidebar as tall as the window, the page beside it. live: listens for changes to this company
// (server-sent events) and asks the page's parts to refresh (scripts/live.js).
export function Shell({ shell, title, children, live = true, scripts = [] }: { shell: ShellProps; title: string; children?: Child; live?: boolean; scripts?: string[] }) {
  return (
    <Document title={`${title} · ${shell.company}`} scripts={[...(live ? ["live.js"] : []), "commands.js", "sidebar.js", ...scripts]}>
      <div class="flex h-screen overflow-hidden bg-white" {...(live ? { "data-live": "/events" } : {})}>
        <Sidebar {...shell} />
        {/* The straight line beside the sidebar runs the window's full height (ui.md). */}
        <main class="flex min-w-0 flex-1 flex-col overflow-hidden border-l border-line">{children}</main>
      </div>
      <CommandBar />
    </Document>
  );
}

// ⌘K's box (pages/commands.tsx draws its results, scripts/commands.js opens it), in every signed-in page.
export function CommandBar() {
  return (
    <div id="commands" hidden class="fixed inset-0 z-40 bg-[rgba(15,23,43,.32)]">
      <div role="dialog" aria-modal="true" aria-label="Go to" class="fixed top-[14vh] left-1/2 z-50 flex max-h-[min(560px,72vh)] w-[600px] -translate-x-1/2 flex-col overflow-hidden rounded-[12px] bg-white shadow-[0_24px_48px_rgba(15,23,43,.2)]">
        <label class="flex h-12 shrink-0 items-center gap-2.5 border-b border-line px-4">
          <Icon name="search" size={16} color="#62748E" />
          <input
            name="q"
            aria-label="Search Bike"
            role="combobox"
            aria-expanded="true"
            aria-controls="command-list"
            autocomplete="off"
            placeholder="Go to an app, a row or a page…"
            class="min-w-0 flex-1 bg-transparent text-[16px] outline-none placeholder:text-[#90A1B9]"
            hx-get="/commands"
            hx-trigger="input changed delay:150ms, bike:open"
            hx-target="#command-list"
            hx-sync="this:replace"
          />
          <kbd class="rounded-[4px] border border-line px-1.5 text-[12px] text-muted">esc</kbd>
        </label>
        <div id="command-list" role="listbox" aria-label="Results" class="min-h-0 flex-1 overflow-y-auto p-2" />
      </div>
    </div>
  );
}


// The quiet segmented control (To do | Waiting on others | Updates, Ontology | Company rules): 28 px on a grey track,
// the active one white, no blue. Each segment is a link, so the choice is in the address.
export function Segmented({ items, label }: { items: { label: Child; href: string; active: boolean }[]; label: string }) {
  return (
    <nav aria-label={label} class="inline-flex shrink-0 gap-0.5 rounded-[8px] bg-fill p-0.5">
      {items.map((it) => (
        <a href={it.href} {...(it.active ? { "aria-current": "page" } : {})} class={cn("inline-flex h-7 items-center gap-1.5 rounded-[6px] px-2.5 text-[14.5px]", it.active ? "bg-white font-medium text-ink shadow-[0_1px_2px_rgba(15,23,43,.08)]" : "text-muted hover:text-ink")}>
          {it.label}
        </a>
      ))}
    </nav>
  );
}
