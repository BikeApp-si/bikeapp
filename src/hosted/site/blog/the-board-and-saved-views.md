date: 2026-12-18
series: feature

# The board and saved views: see the same rows the way your work needs

A sales lead wants contracts by owner, with totals. A contract manager wants only the ones renewing soon. Someone else thinks in steps and wants a board. In Bike, every sheet can be seen all of these ways, and each person can save the ways they use, without anyone changing the app. This post goes through the table's filters and groups, the board, and saved views, and what stays the same underneath all of them.

## One sheet, many ways to look at it

Every app in Bike is made of sheets, and every sheet opens on its Data tab as a table. Above the table is a short toolbar: the view picker, Search, Filter and Options. Everything in this post lives there.

None of it changes the app. A filter, a grouping or a saved view only changes what one person is looking at. Who may see which rows, which steps exist and what the rules do stay exactly as the app says. To change those, an admin uses the Customize tab.

The screenshots in this post come from Fernwood Labs, a test company with sample data that we use to show Bike. Wade, its founder, looks after its Customer contracts.

## Filter: by hand, or in words

Filter opens a menu with every column of the sheet. Pick one and choose what to keep:

- **Steps, choices and people:** tick the ones you want.
- **Text:** rows that contain some words.
- **Numbers, money and dates:** from and to.

Click Apply, and each filter shows as a small chip above the table, with an × to take it off and Clear to take them all off. The footer counts what is showing: "Count 12 · showing 4".

At the top of the menu is a box that says "Describe the contracts…". Type what you want in plain words, such as "active contracts over $20,000 that renew next year", and Bike turns it into the same filters you could have picked by hand. A small AI model reads your words, and Bike maps them onto real columns and checks every value. If something in your words doesn't match a column or a choice, Bike says so plainly rather than guessing. The AI is only shown the columns, steps, choices and people you could pick in the menu yourself, never your rows.

![The Filter menu on Customer contracts: describe the contracts in words, or pick a column](app-filter-menu.jpg "A real screenshot of Bike, from Fernwood Labs, a made-up company.")

## Sort, search and columns

Click a column's header to sort by it; click again to reverse. Press / to search the sheet.

Options › Columns lets you show or hide columns, move them, and freeze the first column so it stays in view as the table scrolls sideways. Drag a column's edge to make it wider. Your columns are kept for you alone: when you arrange the table, nobody else's table changes.

## Group, with subtotals

Options also groups the table by a step, a choice, a person, a linked row, the team of a person, or a date by month. Each group gets a heading and a footer with its count and the sums of its money columns. The sums are worked out by the database from the rows you may see, never estimated by an AI.

Grouped by owner, Fernwood's contracts split into Krishna's 6, adding up to $204,000 a year, and Rita Gomez's 6, adding up to $92,400, with $296,400 in all.

![Customer contracts grouped by owner, each group with its count and its sum: Krishna’s 6 at $204,000 and Rita Gomez’s 6 at $92,400](app-grouped.jpg "A real screenshot of Bike, from Fernwood Labs, a made-up company.")

On a sheet with millions of rows, a group too big to count at once under row security shows its count as about, and leaves out its sums, rather than slowing the page down.

## The board

Any sheet with steps can also be seen as a board: Options › Layout › Board. Each step is a column, each row a card. Drag a card to another column to move it to that step.

Dragging a card is the same move as clicking a step's button on the record, and Bike checks it the same way: is the person allowed to move rows out of this step, may this row enter that one, does a step only apply to some rows. A move Bike refuses leaves the card where it was, with the reason in plain words in a bar, such as "Sable Analytics can't move from Signed to Renewed." A move it accepts runs the rules it sets off and is on the Audit log.

Each column loads 25 cards at a time, so a board stays quick when a step holds hundreds of rows.

![Customer contracts as a board by step, each card with its value and dates](app-board.jpg "A real screenshot of Bike, from Fernwood Labs, a made-up company.")

## Saved views

Once a table shows what you want, keep it. Open the view picker, click Save view…, and give it a name. A view keeps its filters, its sort, its columns, its layout, table or board, and its grouping. It opens again from the picker, and its address can be shared.

Views are yours by default. An admin of the app also sees a box, "Share with everyone who can see Contracts". A shared view is listed for everyone who sees the sheet, tagged Shared.

![Saving a view of active contracts, with the box to share it with everyone who can see Contracts](app-save-view.jpg "A real screenshot of Bike, from Fernwood Labs, a made-up company.")

The important part is what a shared view does not do. It shares a way of looking, never access. When Jon, who owns two onboarding tasks, opens a view of tasks that Wade shared, he sees his two tasks in it, and nothing else. The view's filters apply on top of each person's own access, checked by Bike and again by the database.

## Live, and the same for everyone

Pages update by themselves. When a colleague moves a contract, your table or board redraws that part with your access, without a reload. Two people looking at the same board see the same cards.

Picked rows can be changed together: move them to a step, or change a person column, with the same checks as one at a time. Export as CSV downloads every sheet of the app you may see, and that export is on the Audit log.

## Why it's built this way

**Looking is personal; access is not.** Anyone can arrange their table however helps them, because nothing they do there changes what anyone else may see or do.

**One set of checks.** A drag on a board, a click on a record, an email reply and an agent's call all go through the same door, so the board can't be a shortcut around a rule.

**Numbers from the rows.** Group totals come from the database, from rows you may see, so a subtotal means what it says.

## Try it

Open any sheet with steps, switch to Board, and drag a card on. Then go back to the table, filter it in words, group it by person and save the view. The [Everyday work page](/product/everyday-work) has more, and the post on [everyday work](/blog/everyday-work-point-and-click-for-everyone) covers forms and records.
