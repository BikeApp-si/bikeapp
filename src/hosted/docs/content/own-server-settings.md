# AI, email and settings on your own server

Your own Bike works like bikeapp.si, with a few differences. This page says what they are.

## AI

Bike uses your company's own Anthropic key. Add it in `.env` as `ANTHROPIC_API_KEY`, or in Bike, in Settings › AI, where it is kept sealed with your `SESSION_SECRET` (the one in Settings wins).

With a key, everything works: building and changing apps from words or documents, reports from questions, filters in plain words, and reading a dropped document into a form.

Without one, everything else works: forms, tables, boards, rules, reminders, emails, the books, the Audit log and Undo. Apps then come from an app set, and are changed by hand.

The AI is sent how your apps are set up, and of your data only what one task needs. It never writes to your data.

## Email

Set `SMTP_URL` to your mail relay (`smtp://user:password@host:587`, or `smtps://` on port 465) and `EMAIL_FROM` to an address it may send for. Bike then sends sign-in codes, the morning email, notices and scheduled reports through it.

Without a relay, nothing is emailed. An admin's sign-in code is written to Bike's log instead:

```sh
docker compose logs bike
```

No one else can sign in until a relay is set.

## One company, one address

Your Bike holds one company, at the address in `INSTANCE_URL`. There is no sign-up page and no website: every address that reaches Bike is your company's. Links in Bike's emails use `INSTANCE_URL`, and sign-ins are kept only over https when the address is https.

## Uploaded files and the virus scanner

Uploads are kept in the `files` volume on your server. Every upload is checked by the virus scanner before it is kept; while the scanner is starting, uploads are refused rather than kept unchecked.

## Getting help

Paid support is priced with each company: help installing, help with every update, and email answers within one working day. We never hold access to your server. [Write to us](https://bikeapp.si/contact).
