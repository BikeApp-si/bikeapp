// What the flows share: addresses, the outbox (the codes and emails the service sent), and signing in and up as
// Bike 1's flows do (tests/e2e/helpers.ts), so a ported flow reads the same.
import { expect, type Locator, type Page } from "@playwright/test";
import postgres from "postgres";
import { E2E_DATABASE_URL, E2E_MAIL_PORT, E2E_ROOT_HOST } from "./env.ts";

export const ROOT = `http://${E2E_ROOT_HOST}`;
export const host = (sub: string, path = "/") => `http://${sub}.${E2E_ROOT_HOST}${path}`;

// The flows' database, for the few checks a page can't show (and to clear sign-in limits). Close it when done.
export const db = () => postgres(E2E_DATABASE_URL, { max: 1, onnotice: () => {} });

export type Mail = { id: number; to: string; subject: string; text: string; html: string; replyTo: string | null; attachments: string[] };
export async function mailTo(to: string): Promise<Mail[]> {
  return (await fetch(`http://127.0.0.1:${E2E_MAIL_PORT}/?to=${encodeURIComponent(to)}`)).json() as Promise<Mail[]>;
}

// The emails this address already has, taken before something is sent; what comes after is the new email.
export async function mailSeen(to: string): Promise<Set<number>> {
  return new Set((await mailTo(to)).map((m) => m.id));
}

// The newest email to this address after `seen` whose subject matches, waited for (jobs send some a moment later).
export async function mailAfter(to: string, seen: Set<number>, subject: RegExp | string = /./, timeout = 15_000): Promise<Mail> {
  const until = Date.now() + timeout;
  while (Date.now() < until) {
    const found = (await mailTo(to)).filter((m) => !seen.has(m.id) && (typeof subject === "string" ? m.subject.includes(subject) : subject.test(m.subject))).at(-1);
    if (found) return found;
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`No email to ${to} matching ${subject}`);
}

// The code in the newest code email this address got after `seen`.
export async function codeFor(to: string, seen: Set<number>): Promise<string> {
  const mail = await mailAfter(to, seen, /Your Bike code: \w{3}-\w{3}/);
  return mail.subject.match(/Your Bike code: (\w{3}-\w{3})/)![1]!;
}

// Typed again until the boxes split it (typed before the page's script runs, it all stays in the first box).
export async function typeCode(page: Page, code: string) {
  await expect(async () => {
    await page.getByLabel("Character 1").fill(code.replace("-", ""));
    await expect(page.getByLabel("Character 6")).not.toHaveValue("", { timeout: 1_000 });
  }).toPass({ timeout: 15_000 });
}

// A run signs the same people in many times: the limits (tested in Vitest) start fresh for each sign in.
export async function clearRateLimits() {
  const sql = db();
  try {
    await sql`delete from bike.rate_limit_events`;
  } finally {
    await sql.end();
  }
}

// 1a → 1c → Home on a company's own address.
export async function signIn(page: Page, sub: string, email: string) {
  await clearRateLimits();
  // A page still settling from the flow's last step (a redirect, a panel closing) may navigate as this one starts.
  await page.goto(host(sub, "/login")).catch(async (e: Error) => {
    if (!/interrupted by another navigation/.test(e.message)) throw e;
    await page.goto(host(sub, "/login"));
  });
  const seen = await mailSeen(email);
  await page.getByLabel("Work email").fill(email);
  await page.getByRole("button", { name: "Continue with email" }).click();
  await expect(page.getByRole("heading", { name: "Check your email" })).toBeVisible();
  await typeCode(page, await codeFor(email, seen));
  await page.getByRole("button", { name: "Verify" }).click();
  await page.waitForURL(host(sub, "/home"));
}

// 1b → 1c → 2a → the new address, as sign up runs it; lands on setup's first step (2b).
export async function signUp(page: Page, who: { name: string; email: string; company: string; sub: string }) {
  await clearRateLimits();
  await page.goto(`${ROOT}/signup`);
  await page.getByLabel("Your name").fill(who.name);
  await page.getByLabel("Work email").fill(who.email);
  await page.getByLabel("Company name").fill(who.company);
  const seen = await mailSeen(who.email);
  await page.getByRole("button", { name: "Create company" }).click();
  await expect(page.getByRole("heading", { name: "Check your email" })).toBeVisible();
  await typeCode(page, await codeFor(who.email, seen));
  await page.getByRole("button", { name: "Verify" }).click();
  await expect(async () => {
    await page.getByRole("textbox", { name: "Address" }).fill(who.sub);
    await expect(page.getByText("Available")).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 15_000 });
  await page.getByRole("button", { name: "Continue" }).click();
  await page.waitForURL(host(who.sub, "/setup"));
}

// A choice on a form: a few options show as pills (a radio group), more as a list (G5). Picks either way.
export async function choose(field: Locator, option: string) {
  if ((await field.getAttribute("role")) === "radiogroup") await field.getByRole("radio", { name: option, exact: true }).click();
  else await field.selectOption({ label: option });
}
