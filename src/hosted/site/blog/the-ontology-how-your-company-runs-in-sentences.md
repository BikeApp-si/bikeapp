date: 2026-12-20
series: feature

# The Ontology: how your company runs, in sentences you can read

After a few months, any company's software holds more than anyone remembers. Which app starts a plan in Onboarding? What happens in Accounts when a purchase is received? Who owns Spend? In most systems the answer is in someone's head, or in a diagram drawn once and never updated. In Bike it is one page, the Ontology: every app, every connection between them, and each app in a sentence, kept up to date by Bike from the apps themselves.

## A page about the whole company

Each app in Bike has its own Customize tab, which shows how that one app works, pictured and as plain text. The Ontology is the same idea for the whole company: how the apps fit together.

Admins open it from the sidebar. It has these parts:

- **An opening paragraph** about the company and how it runs.
- **How it all fits together:** a few paragraphs that follow the work across apps, from a hire to their first week, or from a purchase to its bill.
- **Every connection:** each place where one app feeds another, as a line from app to app with a short phrase, such as Hiring starting a plan in Onboarding.
- **Each app in a sentence:** what the app is for, with how many sheets and steps it has, and who owns it.
- **Worth a look:** up to five things that may need attention, from Bike’s own check of the apps first, then the AI’s.

A line at the top says when it was written, from how many apps, and which version it is.

The screenshots in this post come from Fernwood Labs, a test company with sample data that we use to show Bike.

![The Ontology: how Fernwood Labs runs, every connection between its apps, and each app in a sentence](app-ontology-page.jpg "A real screenshot of Bike, from Fernwood Labs, a made-up company.")

## Who writes what

The Ontology is one of the few places where Bike uses AI to write words, so it matters exactly what the AI does and doesn't do.

**Bike works out the facts, with no AI.** The connections between apps come from the apps' own files: a rule in one app that starts or moves a row in another, or a total in one app over another app's rows. Bike counts the sheets and steps, and names each app's owner. People feeds every app, and Bike says so in a fixed sentence, along with how connections work: each starts a row in the next app when a row reaches a step, and both sides record it in the Audit log.

**The AI puts it into words.** Given those facts, the AI writes the opening paragraph, the paragraphs on how it fits together, the sentence for each app, a phrase for each connection, and up to three things worth a look.

**Bike checks what the AI wrote.** Every app and every connection must be covered, and no number may appear that Bike didn't give it. An answer that fails is never shown; the last version stays. And if there's no AI at all, the page is still there, read straight from the apps.

![Who writes the Ontology: Bike works out every connection, count and owner, and checks the AI's words; the AI writes the paragraphs and sentences](blog-ontology-who-writes.png "How Bike works, as this post tells it.")

## Kept up to date by itself

The Ontology is written again when what it reads from has changed: an app added, a rule changed in Customize, a new connection. Not on a timer, and at most once every 10 minutes, so a busy day of changes doesn't mean a busy day of AI calls. An admin can also click Regenerate.

If an admin opens the page while it is out of date, Bike queues a fresh version, and the page shows the last one until it is ready.

![Further down the Ontology: each app in a sentence, with its sheets and steps](app-ontology-lower.jpg "A real screenshot of Bike, from Fernwood Labs, a made-up company.")

## Every version kept

Every version of the Ontology is kept, and only added to. Versions lists each one with when it was written and a note in fixed words, such as "Written after Customer contracts was added. 6 apps."

Open an old one and it shows, read only, under a line that says which version you are reading and that it describes the company as it was then. Any version downloads as plain text. So when someone asks how the company worked before a change in the spring, the answer is one click away, in sentences.

## Company rules

Beside the Ontology is a second tab, Company rules: rules that belong to the whole company rather than one app, such as "every new student gets a fee card for the year", which starts a row in Fees whenever Classes and students adds a student. An admin reads them there in the same plain words.

## Who sees it

The Ontology is for admins. It describes every app, including ones most people may not see, so Bike refuses it to everyone else, including its old versions and its download.

## What it's for

**A new admin's first hour.** Instead of opening every app, a new admin reads one page and knows how the company's work moves.

**Before a change.** Before asking Customize to change Spend, an admin can see what reads from it. Customize then lists anything that changes with it under Also changes, but the Ontology shows the whole picture first.


**For an auditor or a new partner.** The plain-text download is a description of how the company's systems work, written from the systems themselves.

## Why it's built this way

**Facts from the apps, words from the AI.** The parts that must be right, which apps connect and how, are worked out by Bike. The AI only writes them up, and its words are checked.

**Never out of date.** It is written again when the apps change, so it can't drift from how things really work.

**A history of how the company works.** Every version is kept, so the way the company ran at any point can be read back.

## Try it

Open the Ontology as an admin and read your company in sentences. Then change a rule in Customize, and come back to see the new version and the note that says why. The [How it works page](/how-it-works) shows where the Ontology sits among Bike's other parts.
