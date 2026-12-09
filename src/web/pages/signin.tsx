// Sign-in at a company's address (F8): 1a the email, 1c the code, 1d a wrong or expired code; the hand-off from
// sign-up; Log out. Plain forms that post and redirect, so they work before any script loads.
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { checkSignInCode, requestSignInCode } from "../../auth/signin.ts";
import { endSession, redeemHandoff, SESSION_COOKIE, SESSION_TTL_MS } from "../../auth/session.ts";
import { companyLogo } from "../../kernel/settings.ts";
import { mailRelay, orUnsent } from "../../mail/send.ts";
import { AuthHeading, AuthPage, CodeBoxes, Document, ErrorText, Field, inputClass, LinkButton, Muted, Note, PrimaryButton } from "../kit.tsx";
import { requestMeta, secureCookies } from "../request.ts";
import { company, type Ctx, type Deps, type RouteDef } from "../routes.ts";
import { Icon } from "../icons.tsx";
import { AFTER_SIGN_IN } from "../../mcp/oauth.tsx";

export const UNSENT = "We couldn’t send the code just now. Try again in a minute.";
const LOGIN_COOKIE = "bike_login";
const RESEND_SECONDS = 60;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const minutes = (n: number) => `${n} ${n === 1 ? "minute" : "minutes"}`;
const tooMany = (n: number) => `Too many codes. Try again in ${minutes(n)}.`;

export function sessionCookie(c: Ctx, d: Deps, token: string) {
  setCookie(c, SESSION_COOKIE, token, { httpOnly: true, sameSite: "Lax", secure: secureCookies(d), path: "/", maxAge: SESSION_TTL_MS / 1000 });
}

// The logo's address for the sign-in page, its version in it so a new logo isn't served from the cache.
async function logoOf(d: Deps, c: Ctx): Promise<{ logo?: string }> {
  const logo = await companyLogo(d.sql, company(c).address);
  return logo ? { logo: `/logo?v=${logo.updatedAt.getTime()}` } : {};
}

type Pending = { email: string; sentAt: number };
function pending(c: Ctx): Pending | null {
  try {
    const p = JSON.parse(getCookie(c, LOGIN_COOKIE) ?? "") as Pending;
    return typeof p.email === "string" && typeof p.sentAt === "number" ? p : null;
  } catch {
    return null;
  }
}
const setPending = (c: Ctx, d: Deps, p: Pending) => setCookie(c, LOGIN_COOKIE, JSON.stringify(p), { httpOnly: true, sameSite: "Lax", secure: secureCookies(d), path: "/", maxAge: 15 * 60 });

// 1a Log in on the company's own address.
// logo: the company's logo's address (/logo?v=…), when an admin has uploaded one; it replaces Bike's B and the tab's icon.
export function LoginPage({ company: name, email = "", error, logo }: { company: string; email?: string; error?: string; logo?: string }) {
  return (
    <Document title={`Sign in · ${name}`} {...(logo ? { icon: logo } : {})}>
      <AuthPage width={380}>
        <AuthHeading title="Welcome back" {...(logo ? { logo: { src: logo, alt: name } } : {})}>Sign in to your company’s Bike</AuthHeading>
        <form method="post" action="/login" class="flex flex-col gap-4">
          <Field label="Work email">
            <input name="email" type="email" autocomplete="email" required autofocus value={email} class={inputClass} />
          </Field>
          {error ? <ErrorText>{error}</ErrorText> : null}
          <PrimaryButton>Continue with email</PrimaryButton>
        </form>
        <Muted>We’ll email you a 6-character code. No password to remember.</Muted>
      </AuthPage>
    </Document>
  );
}

export type CodeState = { status: "sent" } | { status: "wrong"; triesLeft: number } | { status: "expired" } | { status: "limited"; retryInMinutes: number } | { status: "unsent" };

const wrongText = (n: number) => `That code doesn’t match. ${n} ${n === 1 ? "try" : "tries"} left before we send a new one.`;

// 1c and 1d. noRelay: no mail relay yet, so admins' codes go to the log.
export function CodePage({ company: name, email, state, secondsLeft, noRelay, action = "/code", back = "/login" }: { company: string; email: string; state: CodeState; secondsLeft: number; noRelay?: boolean; action?: string; back?: string }) {
  const wrong = state.status !== "sent";
  return (
    <Document title={`Sign in · ${name}`} scripts={["code-boxes.js"]}>
      <AuthPage width={420}>
        <a href={back} class="inline-flex items-center gap-1.5 self-start text-[15px] text-muted">
          <Icon name="chevron-left" size={14} />
          Use a different email
        </a>
        <AuthHeading title={noRelay ? "Find your code in the log" : "Check your email"}>
          {noRelay ? (
            <>This Bike has no mail relay yet, so admins’ codes go to Bike’s log, not email. It expires in 10 minutes.</>
          ) : wrong ? (
            <>
              Code sent to <b class="font-medium text-[#09090B]">{email}</b>
            </>
          ) : (
            <>
              We sent a 6-character code to <b class="font-medium text-[#09090B]">{email}</b>. It expires in 10 minutes.
            </>
          )}
        </AuthHeading>
        <form method="post" action={action} class="flex flex-col gap-4">
          <CodeBoxes wrong={wrong} />
          {state.status === "wrong" ? <ErrorText class="-mt-1">{wrongText(state.triesLeft)}</ErrorText> : null}
          {state.status === "expired" ? (
            <ErrorText class="-mt-1">
              That code has expired. <LinkButton name="intent" value="resend" formnovalidate>Send a new code</LinkButton>.
            </ErrorText>
          ) : null}
          {state.status === "unsent" ? <ErrorText class="-mt-1">{UNSENT}</ErrorText> : null}
          {state.status === "limited" ? <ErrorText class="-mt-1">{tooMany(state.retryInMinutes)}</ErrorText> : null}
          <PrimaryButton name="intent" value="verify">Verify</PrimaryButton>
          {state.status === "expired" ? null : (
            <Muted>
              {wrong ? (
                <LinkButton name="intent" value="resend" formnovalidate>Send a new code</LinkButton>
              ) : (
                <span x-data={`{ left: ${Math.max(0, secondsLeft)} }`} x-init="setInterval(() => left = Math.max(0, left - 1), 1000)">
                  <span x-show="left > 0">
                    Didn’t get it? Resend in <span x-text="Math.floor(left / 60) + ':' + String(left % 60).padStart(2, '0')">{`${Math.floor(secondsLeft / 60)}:${String(Math.max(0, secondsLeft) % 60).padStart(2, "0")}`}</span>
                  </span>
                  <span x-cloak x-show="left === 0">
                    Didn’t get it? <LinkButton name="intent" value="resend" formnovalidate>Resend</LinkButton>
                  </span>
                </span>
              )}
            </Muted>
          )}
        </form>
        {noRelay ? (
          <Note>On the server, look in Bike’s log for “Sign-in code”. Once your IT sets a mail relay, codes come by email.</Note>
        ) : wrong ? null : (
          <Note icon="shield">Letters and numbers, not case-sensitive. You can paste the whole code. Check spam for “Your Bike code”.</Note>
        )}
      </AuthPage>
    </Document>
  );
}

const secondsLeft = (p: Pending, now: Date) => RESEND_SECONDS - Math.floor((now.getTime() - p.sentAt) / 1000);

export const signInRoutes: RouteDef[] = [
  {
    method: "get",
    path: "/",
    access: "company",
    handle: (c) => c.redirect("/home", 303),
  },
  {
    method: "get",
    path: "/login",
    access: "company",
    handle: async (c, d) => c.html(<LoginPage company={company(c).name} {...await logoOf(d, c)} />),
  },
  {
    // The company's logo, for anyone at its address, signed in or not: only that image.
    method: "get",
    path: "/logo",
    access: "company",
    handle: async (c, d) => {
      const logo = await companyLogo(d.sql, company(c).address);
      if (!logo) return c.notFound();
      return c.body(logo.bytes as Uint8Array<ArrayBuffer>, 200, { "Content-Type": logo.mime, "Cache-Control": "public, max-age=300" });
    },
  },
  {
    method: "post",
    path: "/login",
    access: "company",
    handle: async (c, d) => {
      const co = company(c);
      const form = await c.req.formData();
      const email = String(form.get("email") ?? "").trim().toLowerCase();
      if (!EMAIL.test(email)) return c.html(<LoginPage company={co.name} email={email} error="Please enter your work email." {...await logoOf(d, c)} />, 400);
      const now = d.now();
      const sent = await orUnsent(() => requestSignInCode(d.sql, co, email, requestMeta(c), now), () => null);
      if (!sent) return c.html(<LoginPage company={co.name} email={email} error={UNSENT} {...await logoOf(d, c)} />, 503);
      if (!sent.ok) return c.html(<LoginPage company={co.name} email={email} error={tooMany(sent.retryInMinutes)} {...await logoOf(d, c)} />, 429);
      setPending(c, d, { email, sentAt: now.getTime() });
      return c.redirect("/code", 303);
    },
  },
  {
    method: "get",
    path: "/code",
    access: "company",
    handle: (c, d) => {
      const p = pending(c);
      if (!p) return c.redirect("/login", 303);
      return c.html(<CodePage company={company(c).name} email={p.email} state={{ status: "sent" }} secondsLeft={secondsLeft(p, d.now())} noRelay={!mailRelay()} />);
    },
  },
  {
    method: "post",
    path: "/code",
    access: "company",
    handle: async (c, d) => {
      const co = company(c);
      const p = pending(c);
      if (!p) return c.redirect("/login", 303);
      const form = await c.req.formData();
      const now = d.now();
      const page = (state: CodeState, sentAt = p.sentAt) =>
        c.html(<CodePage company={co.name} email={p.email} state={state} secondsLeft={secondsLeft({ ...p, sentAt }, now)} noRelay={!mailRelay()} />, state.status === "sent" ? 200 : 400);
      const fresh = () => setPending(c, d, { email: p.email, sentAt: now.getTime() });
      return orUnsent(
        async () => {
          if (form.get("intent") === "resend") {
            const sent = await requestSignInCode(d.sql, co, p.email, requestMeta(c), now);
            if (!sent.ok) return page({ status: "limited", retryInMinutes: sent.retryInMinutes });
            fresh();
            return page({ status: "sent" }, now.getTime());
          }
          const r = await checkSignInCode(d.sql, co, p.email, String(form.get("code") ?? ""), requestMeta(c), now);
          if (r.ok) {
            sessionCookie(c, d, r.sessionToken);
            deleteCookie(c, LOGIN_COOKIE, { path: "/" });
            // Back to allowing an app, when that is what sent them here (mcp/oauth.tsx); nowhere else.
            const after = getCookie(c, AFTER_SIGN_IN);
            if (after?.startsWith("/oauth/authorize?")) return c.redirect(after, 303);
            return c.redirect("/home", 303);
          }
          if (r.newCodeSent) {
            fresh();
            return page({ status: "sent" }, now.getTime());
          }
          // No code is waiting (expired, used up or never sent).
          if (r.triesLeft === null) return page({ status: "expired" });
          return page({ status: "wrong", triesLeft: r.triesLeft });
        },
        () => page({ status: "unsent" }),
      );
    },
  },
  {
    // From sign-up on the root address: one use, 60 seconds, this company only.
    method: "get",
    path: "/handoff",
    access: "company",
    handle: async (c, d) => {
      const token = c.req.query("t") ?? "";
      const session = token ? await redeemHandoff(d.sql, company(c).address, token, d.now()) : null;
      if (!session) return c.redirect("/login", 303);
      sessionCookie(c, d, session);
      return c.redirect("/home", 303);
    },
  },
  {
    // Log out: ends this address's session only (other companies stay signed in), then 1a.
    method: "post",
    path: "/logout",
    access: "company",
    handle: async (c, d) => {
      await endSession(d.sql, company(c).address, getCookie(c, SESSION_COOKIE), d.now());
      deleteCookie(c, SESSION_COOKIE, { path: "/" });
      return c.redirect("/login", 303);
    },
  },
];
