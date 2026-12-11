import { describe, expect, it } from "vitest";
import { workspaceUrl } from "../../web/host.ts";
import { codeEmail } from "../code-email.ts";
import { digestEmail } from "./digest.ts";
import { markUrl } from "./frame.ts";
import { morningEmail } from "./morning.ts";
import { notifyEmail, notifyManyEmail, readyEmail } from "./notify.ts";
import { replyEmail } from "./reply.ts";

// From Bike 1's templates/header.test.ts: every email opens with the company's logo once it has one, Bike's B until
// then (and for sign-up). Freewheel's emails also link each row on the company's own address.

const LOGO_AT = new Date("2026-10-27T09:00:00Z");
const company = (logoAt: Date | null) => markUrl({ address: "fernwood", logoAt });

describe("the mark at the top of every email", () => {
  it("is the company's logo once uploaded, from its own address; Bike's B otherwise", () => {
    expect(company(LOGO_AT)).toBe(workspaceUrl("fernwood", `/logo.png?v=${LOGO_AT.getTime()}`));
    expect(company(null)).toMatch(/\/email-logo\.png$/);
    expect(markUrl(null)).toMatch(/\/email-logo\.png$/);
  });

  it("is in the code, morning, notify and ready emails", () => {
    const mark = company(LOGO_AT);
    const at = new Date("2026-10-27T10:00:00Z");
    const base = { to: "maya@fernwood.dev", address: "fernwood", mark };
    const emails = [
      codeEmail({ to: "maya@fernwood.dev", firstName: "Maya", company: "Fernwood Labs", code: "K7P2QX", browser: null, os: null, city: null, at, timeZone: "UTC", mark }),
      morningEmail({ ...base, firstName: "Maya", company: "Fernwood Labs", date: "2026-10-27", items: [] }),
      notifyEmail({ ...base, payload: { message: "Hi", app: "spend", appName: "Spend", sheet: "s", row: "r", title: "Taxi" } }),
      readyEmail({ ...base, payload: { app: "spend", appName: "Spend" } }),
      notifyManyEmail({ ...base, payload: { app: "spend", appName: "Spend", items: [{ message: "Hi", app: "spend", appName: "Spend", sheet: "s", row: "r", title: "Taxi" }] } }),
      digestEmail({ ...base, firstName: "Maya", formats: { currency: "USD", grouping: "standard", dates: "mdy", yearStart: 1 }, mail: { title: "Open deals", app: "Deals", appId: "deals", sheetId: "d", on: "2026-10-27", columns: ["Deal"], rows: [] } }),
      replyEmail({ ...base, firstName: "Maya", mail: { subject: "Re: Hi", inReplyTo: "<m@x>", done: [], skipped: [] } }),
    ];
    for (const e of emails) expect(e.html).toContain(`<img src="${mark}"`);
  });
});

describe("one email for several reminders", () => {
  it("says each message once, with a link to every row it is about", () => {
    const item = (message: string, row: string, title: string) => ({ message, app: "sales", appName: "Sales pipeline", sheet: "deals", row, title });
    const e = notifyManyEmail({
      to: "maya@fernwood.dev",
      address: "fernwood",
      mark: company(null),
      payload: { app: "sales", appName: "Sales pipeline", items: [item("It is time to follow up.", "r1", "Goutham SV"), item("It is time to follow up.", "r2", "Robinson Jose"), item("A demo is today.", "r3", "Hical")] },
    });
    expect(e.subject).toBe("Sales pipeline · 3 reminders");
    expect(e.html.match(/It is time to follow up\./g)).toHaveLength(1);
    for (const row of ["r1", "r2", "r3"]) expect(e.html).toContain(`row=${row}`);
    expect(e.text).toContain("- Robinson Jose: ");
  });
});

describe("what the morning email lists", () => {
  it("names each item's app, row and what it asks, each opening its row", () => {
    const e = morningEmail({
      to: "priya@fernwood.dev",
      address: "fernwood",
      mark: company(null),
      firstName: "Priya",
      company: "Fernwood Labs",
      date: "2026-10-27",
      replies: true,
      items: [{ app: "time-off", appName: "Time off", sheetId: "requests", rowId: "r1", title: "Maya Chen", rowName: "Request", step: "Submitted", label: "Approve or decline", due: "2026-10-27" }],
    });
    expect(e.subject).toBe("1 thing waits on you at Fernwood Labs");
    expect(e.text).toContain("Time off  Maya Chen  Submitted · approve or decline, due today");
    expect(e.text).toContain(workspaceUrl("fernwood", "/a/time-off?sheet=requests&row=r1"));
    expect(e.text).toContain("Reply to this email to act on it in your own words.");
  });
});

describe("Bike's answer to a reply", () => {
  it("lists each change with its Undo, then what it skipped and why, in the same thread", () => {
    const e = replyEmail({
      to: "priya@fernwood.dev",
      address: "fernwood",
      mark: company(null),
      firstName: "Priya",
      mail: {
        subject: "Re: 1 thing waits on you at Fernwood Labs",
        inReplyTo: "<abc@mail.example>",
        done: [{ text: "Approved Maya Chen in Time off", changeSet: "11111111-1111-4111-8111-111111111111" }],
        skipped: [{ what: "A delete", why: "Rows aren't deleted by email. Open Bike to delete it." }],
      },
    });
    expect(e.subject).toBe("Re: 1 thing waits on you at Fernwood Labs");
    expect(e.headers).toEqual({ "In-Reply-To": "<abc@mail.example>", References: "<abc@mail.example>" });
    expect(e.text).toContain("Done, Priya. Bike made this change from your reply:");
    expect(e.text).toContain(`Approved Maya Chen in Time off\nUndo: ${workspaceUrl("fernwood", "/undo?set=11111111-1111-4111-8111-111111111111")}`);
    expect(e.text).toContain("A delete: Rows aren't deleted by email. Open Bike to delete it.");
  });
});
