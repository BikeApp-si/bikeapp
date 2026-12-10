date: 2026-12-17
series: stack

# The stack behind Bike, part 3: HTMX and Alpine, the parts that move

A business app is mostly forms and tables, but it can't feel like a website from 2005: a card dragged on a board has to move at once, a filter has to apply without the page going white, and a table has to change when a colleague changes a row. This third part of our series on how Bike is built covers the two small libraries that make Bike's pages move, HTMX and Alpine, the live updates beside them, and the one rule that keeps every moving part as safe as the page it sits in.

## Where part 2 left off

In [part 1](/blog/stack-1-one-node-service-pages-drawn-on-the-server) we described Bike as one Node service that draws every page on the server, and in [part 2](/blog/stack-2-postgresql-real-tables-and-row-security) the PostgreSQL database behind it, with real tables and row security. Part 1 named HTMX and Alpine in passing. This part is about them.

The starting point is simple: the server already knows how to draw any page, completely, with the person's access checked. The question is how to change only part of a page, without a second program in the browser that also knows how to draw it.

## HTMX: ask the server for a part

HTMX is a small JavaScript library, a single file, that lets any element on a page ask the server for HTML and put it somewhere. It is written as a few extra words on the HTML itself, each answering one question:

- **what to ask for:** an address on the server, to read or to send a form to,
- **where the answer goes:** this element, or another one, such as the side panel,
- **how it goes in:** in place of the element, inside it, or after it,
- **when:** a click, a change, a key, or an event Bike sends.

So a row in a table can say: when clicked, get this row's record and put it in the side panel. A filter menu can say: when Apply is clicked, post the filters and replace the table. The server answers with the part already drawn, the same way it draws the whole page.

![A click, HTMX asks for one part of the page, the server checks the page's own access, and swaps the part in](blog-stack-3-swap.png "Bike’s own stack.")

Bike uses HTMX for nearly everything that moves: opening records, changing a cell, adding a row in the table, the filter and options menus, Customize's preview, approving and posting. Bike's pages carry a few hundred of these attributes, and no client-side templates at all.

## Alpine: small things with no server

Some things on a page don't need the server: opening a menu, showing a toggle, closing a panel with the Escape key. For those Bike uses Alpine, another small library, also written as extra words on the HTML: one holds a little state, such as whether a menu is open, one shows or hides something by it, and one reacts to a click or a key.

Alpine never holds company data that matters. It holds whether a menu is open. Anything that changes a row goes to the server.

## Live updates: which sheets changed, never the values

When someone changes a row, the people looking at the same sheet should see it. Bike does that with server-sent events: an open page keeps one simple connection to the server, and the server sends a short message down it when something happens.

The message says only which sheets of the company changed. It never carries values. On the page, each part that shows one of those sheets hears the message and asks the server for itself again, through HTMX, as the person who is looking. The server reads the rows with that person's access and draws the part.

So a live update can never show a row to someone who may not see it: the update doesn't carry rows, and the redraw is an ordinary request with the ordinary checks. The counts of what waits on you in the sidebar refresh the same way.

![HTMX asks the server for a new part; Alpine handles menus and toggles with no server; server-sent events say which sheets changed, never the values](blog-stack-3-three.png "Bike’s own stack.")

## The rule: a part is checked like its page

Here is the risk with any page made of parts. The full page checks who you are and what you may see. But each part is also its own address on the server, and an address can be called directly. If a part forgot a check its page had, it would be a side door.

Bike closes that door in code. Every route that draws a part of a page names the page it belongs to, and must have exactly that page's access: a part of an admins-only page is admins-only. This is checked when the service starts. A part with different access from its page, or that names a page that doesn't exist, stops the service from starting at all, and a test checks every part of the open-source Bike the same way.

And behind the route's check, the kernel and the database check every read again, as part 2 described. Three layers, for a part as for a page.

## Small scripts, split by feature

A few things need a little more than attributes: dragging cards on a board, moving through a table with the keyboard, the ⌘K search, the live updates. Each is its own small script file, a few dozen lines, loaded as it is. The board's script, for example, only notices which card was dropped on which step and asks the server to move it. The server decides. A move the kernel refuses leaves the card where it was, with the reason in a bar.

There is no front-end build. HTMX and Alpine are served as their makers publish them, and Bike's scripts are plain files. As part 1 measured, everything a sheet page loads, styles and scripts together, comes to 49 KB compressed.

## One set of components

Because every page is drawn on the server, Bike's buttons, menus, tables, pills and panels are functions in one shared file. A page doesn't style its own button: it calls the button. When the look changes, it changes in one place for every page. A live gallery of every component runs in development, so a change can be seen everywhere it shows before it ships.

## Why not React

The usual way to build an app like Bike today is a front-end framework such as React, with the browser drawing the pages from data the server sends. It is a good tool, and we used it in the first Bike. We chose not to here, for reasons a customer feels:

- **One place that draws.** With HTMX, the server is the only thing that knows how to turn rows into a page. There is no second copy in the browser to fall out of step, or to be sent data it shouldn't draw.
- **Access in one place.** The browser never holds a list of rows to filter for display. What arrives is what the person may see, already drawn.
- **Small and fast.** No framework to download and start before the page works. The page arrives drawn.
- **Fewer moving parts.** No build step, no client-side state to keep in sync with the server, fewer packages to keep up to date and secure.
- **Works for agents too.** The same kernel calls that draw a page serve agents over MCP. Nothing important lives only in the browser.

## The honest trade-offs

- **Some things are harder.** Very rich interactions, such as drawing on a canvas or editing many cells at once offline, are easier with a framework. Bike doesn't do those today.
- **Every change goes to the server.** That is the point, but it means a slow connection is felt. Parts are small to keep each answer quick.
- **Fewer people know it.** React is what most front-end developers learn first. HTMX is simpler to learn, but it is less familiar.

## Next in the series

Part 4 goes underneath the pages: how Bike runs its jobs, schedules, morning emails and live updates on PostgreSQL alone, with no separate queue to install. For how a change travels from a person's words to the database, see [How it works](/how-it-works).
