date: 2026-12-10
series: stack

# The stack behind Bike, part 1: one Node service, pages drawn on the server with Hono

Most business software today is many programs talking to each other, with a large app downloaded into your browser on top. Bike is one program, and it sends your browser finished pages. This first part of our series on how Bike is built explains that choice: what runs where, why we draw pages on the server, and what it means for speed, for your bill, and for running Bike on your own server.

## What "the stack" means

A product's stack is the set of tools it is built from: the programming language, the database, the libraries that draw pages and send email, and how they fit together. Most customers never need to know it. But the stack decides things you do feel: how fast a page opens, how much a server costs, how many things can break, and whether you could ever run the software yourself.

Bike is written in TypeScript, a version of JavaScript that checks the code for mistakes before it runs, and runs on Node.js, the common way to run JavaScript on a server. Its data lives in PostgreSQL, the open-source database, which is the subject of part 2 of this series.

## One process does everything

Bike runs as one program, one "process" in the language of servers. That one process does all of this:

- **The pages.** Every screen a person sees, from the Data tab to the Audit log.
- **The engine.** The part of Bike that checks and makes every change, which we call the kernel.
- **MCP.** The door AI agents use, such as Claude Code or Claude Desktop, to read and change data in Bike, under the same checks as a person.
- **Email.** The emails Bike sends, and on bikeapp.si the replies people send back, which Bike reads as data.
- **The jobs.** Work that happens on its own: rules that fire on a date, repeats, the morning and Monday emails, scheduled reports, and the slower AI work, such as building an app from your documents.

Many systems split these into separate services: one for the website, one for the background jobs, a separate queue product between them, perhaps another for email. Each split is one more thing to run, to watch, to upgrade, and to keep talking to the others.

We kept them together. The background jobs, for example, are kept in a table in your company's own database. When a change needs follow-up work, the job is written in the same step as the change itself, so it exists only if the change does. The database then wakes the worker straight away, and the worker also looks every minute in case it missed one. There is no separate queue to install or lose messages in.

Email works the same way. Emails that can wait go into an outbox in the database and are sent from there. On bikeapp.si they go through Postmark, an email delivery service; on your own server, through your company's own mail server. If no mail server is set yet, the outbox simply waits, and nothing is lost.

**The trade-off.** One process means one place for everything to share. Bike's worker runs beside the pages by default; for more room, a second process can serve pages with its worker switched off. Beyond that, Bike grows by running on a bigger machine. For a company of 10 to 50 people, that is the right trade: far fewer moving parts, for a limit most companies of that size will never reach.

![One Node service: pages, the kernel, MCP for agents, email and jobs in one process, with Postgres beside it](blog-stack-1-process.png "Bike’s own stack.")

## Pages drawn on the server, with Hono

The web framework underneath, the library that answers each request, is **Hono**: a small, fast framework for TypeScript.

Hono can describe a page in JSX, a way of writing HTML inside code that many developers know from React. We use it only as a template language, on the server. When you open a page, Bike reads the rows you may see, writes the finished HTML, and sends it. Nothing is drawn in your browser by a framework. The browser does what it has always been best at: showing a page.

This is the opposite of the "single-page app" approach common in modern business software, built with tools such as React and Next.js. There, the browser first downloads the app's code, then asks the server for data, then draws the page itself. That approach can make very rich screens, and we used it in the first version of Bike. But it puts a second program in every browser, which has to be downloaded, kept in step with the server, and secured on its own.

Drawing pages on the server keeps one copy of the truth. Who may see a row is decided in the same place the page is drawn, by the same kernel that makes every change. A page can't show what its person isn't allowed to see, because it never receives it.

## HTMX and Alpine for the parts that move

A page that never changed until you reloaded it would feel old. Two small libraries give Bike's pages their life without bringing back a front-end app.

- **HTMX** lets any part of a page ask the server for a new piece of HTML and swap it in. Open a record, move a card, filter a sheet: the server sends just the part that changes, already drawn.
- **Alpine** handles the small things that need no server at all: opening a menu, showing a toggle, closing a panel with the Escape key.

On top of these, Bike has five small scripts of its own, each for one feature: keyboard moves in a table, dragging cards on a board, the search box that opens with ⌘K, the boxes for typing a sign-in code, and live updates.

Live updates use server-sent events, a simple way for the server to keep telling an open page that something happened. When someone changes a sheet, Bike tells each open page of that company which sheets changed, and never the values. The page's parts then ask again, with their own person's access, and redraw. So even a live update can't leak a row to someone who shouldn't see it.

![A click, the server draws the part of the page that changes, and HTMX swaps it in](blog-stack-1-request.png "Bike’s own stack.")

## No front-end build

Most modern web projects have a "build": a step that bundles, compiles and shrinks the front-end code before it can be served, with its own set of tools and its own ways of breaking.

Bike has no front-end build. The server's TypeScript runs as it is, through a tool called tsx. HTMX and Alpine are served as their makers publish them. Bike's own scripts are plain files. The only thing prepared ahead is the stylesheet, made once with Tailwind, a library for styling pages, when Bike's image is built. Every file the browser loads is read from disk once and then served from memory.

For us, this means fewer tools between writing a line and seeing it work. For you, it means fewer things that can go wrong in an update, and a product that is simpler to inspect if you run it yourself.

## Small pages

We measured what a page costs to download. Everything a sheet page loads, the stylesheet, HTMX, Alpine and Bike's own scripts, comes to **49 KB** when compressed as browsers receive it. Other pages load less. That is the whole of the page code: the rest of what arrives is the page itself, already drawn.

Small pages matter most where connections and computers are not the newest: a phone on a weak signal, an older laptop on the warehouse floor, an office on a busy line. There is less to download, and almost nothing for the browser to work out before it can show the page.

We publish speed only as measured results, on the [Performance page](/performance), with how each number was taken.

## What it means for you

**Speed.** The server sends a finished page, and later only the parts that change. Your browser has no app to start up first.

**Small bills.** One process and one database are cheap to run. Together with using AI once per change rather than on every click, that keeps what Bike costs to run, and so what it costs you, small.

**Your own server.** Because Bike is one program and one database, running it yourself is a short list. The open-source Bike comes with a single setup file for Docker, the common tool for running server software in containers: Bike itself, PostgreSQL, a virus checker for uploads, a nightly database backup kept for 14 days, and optional HTTPS. The [install guide](/docs/install) walks through it, and the [open source page](/open-source) explains what you get.

## The honest trade-offs

Every choice costs something.

- **It needs a connection.** Pages come from the server, so Bike doesn't work offline.
- **Rich screens take more care.** A drag-and-drop board or a keyboard-driven table needs hand-written script, which a big front-end framework would give more readily. We keep these scripts small and few.
- **Fewer ready-made parts.** There are fewer off-the-shelf screen components for this way of working than for React. We build our own shared components, and keep a live gallery of them, so every screen uses the same ones.
- **One process grows by getting bigger.** That suits companies of Bike's size; it would not suit a company of 50,000.

We think those are the right costs for a system that must be fast, cheap, safe and yours to run.

## Next in the series

Part 2 goes one layer down, into PostgreSQL: a schema for each company, real typed tables built from each app, row-level security so everyone sees only their part, and the one door every change goes through.
