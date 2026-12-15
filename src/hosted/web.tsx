// The hosted service's pages on the root address (F8): sign-in by the company's address, and sign-up 1b → 1c → 2a,
// which makes the company and hands off to its own address; and the website (F17, site/). Hosted only.
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { AddressError, addressAvailable } from "../kernel/directory.ts";
import { checkAddress, suggestAddress } from "../lib/address.ts";
import { timeZoneOptions } from "../lib/timezones.ts";
import { orUnsent } from "../mail/send.ts";
import { PUBLIC_DOMAIN, workspaceUrl } from "../web/host.ts";
import { Icon } from "../web/icons.tsx";
import { AddressInput, AuthHeading, AuthPage, Divider, Document, ErrorText, Field, inputClass, linkClass, Muted, PrimaryButton } from "../web/kit.tsx";
import { CodePage, minutes, UNSENT, type CodeState } from "../web/pages/signin.tsx";
import { requestMeta, secureCookies } from "../web/request.ts";
import type { Ctx, Deps, RouteDef } from "../web/routes.ts";
import { NOT_INVITED, TRIAL_ENDED, trialCode } from "./pilot.ts";
import { siteRoutes } from "./site/routes.tsx";
import { creditsRoutes } from "./credits-pages.tsx";
import { rememberSource, sourceOf } from "./source.ts";
import { botLike, checkSignupCode, checkSignupInput, COMPANY_MAX, finishSignup, NAME_MAX, resendSignupCode, signupForToken, startSignup, TRAP_FIELD, TRY_AGAIN } from "./signup.ts";

const SIGNUP_COOKIE = "bike_signup";
type Pending = { token: string; timeZone: string; sentAt: number };

function pending(c: Ctx): Pending | null {
  try {
    const p = JSON.parse(getCookie(c, SIGNUP_COOKIE) ?? "") as Pending;
    return typeof p.token === "string" ? p : null;
  } catch {
    return null;
  }
}
const setPending = (c: Ctx, d: Deps, p: Pending) => setCookie(c, SIGNUP_COOKIE, JSON.stringify(p), { httpOnly: true, sameSite: "Lax", secure: secureCookies(d), path: "/", maxAge: 60 * 60 });

const AlreadyOnBike = () => (
  <>
    <Divider />
    <Muted>
      Already on Bike?{" "}
      <a href="/login" class={linkClass}>
        Log in
      </a>
    </Muted>
  </>
);

// Log in on the root address: there is no company chooser, so it asks for the company's address.
function RootLogin({ error }: { error?: string }) {
  return (
    <Document title="Sign in · Bike">
      <AuthPage width={380}>
        <AuthHeading title="Welcome back">Sign in to your company’s Bike</AuthHeading>
        <form method="post" action="/login" class="flex flex-col gap-4">
          <Field label="Company address">
            <AddressInput name="address" domain={PUBLIC_DOMAIN} attrs={{ autofocus: true }} />
          </Field>
          {error ? <ErrorText>{error}</ErrorText> : null}
          <PrimaryButton>Continue</PrimaryButton>
        </form>
        <Divider />
        <Muted>
          New to Bike?{" "}
          <a href="/signup" class={linkClass}>
            Create a company
          </a>
        </Muted>
      </AuthPage>
    </Document>
  );
}

type SignupValues = { name: string; email: string; company: string };

// 1b Create your company. From a trial link (?invite=), anyone may sign up while the link is listed.
function SignupPage({ invite, startedAt, values = { name: "", email: "", company: "" }, error }: { invite: string | null; startedAt: number; values?: SignupValues; error?: string }) {
  if (invite && !trialCode(invite))
    return (
      <Document title="Create your company · Bike">
        <AuthPage width={400}>
          <AuthHeading title="Create your company">{TRIAL_ENDED}</AuthHeading>
          <AlreadyOnBike />
        </AuthPage>
      </Document>
    );
  return (
    <Document title="Create your company · Bike">
      <AuthPage width={400}>
        <AuthHeading title="Create your company">Set up in a few minutes. No credit card needed.</AuthHeading>
        <form method="post" action="/signup" class="flex flex-col gap-4">
          {/* The browser's time zone goes along, for the code email and 2a. */}
          <input type="hidden" name="timeZone" value="" x-data x-init="$el.value = Intl.DateTimeFormat().resolvedOptions().timeZone" />
          {invite ? <input type="hidden" name="invite" value={invite} /> : null}
          {/* The bot check (signup.ts): when the form was drawn, and a field no person sees or fills. */}
          <input type="hidden" name="started" value={String(startedAt)} />
          <input type="text" name={TRAP_FIELD} value="" tabindex={-1} autocomplete="off" aria-hidden="true" class="absolute -left-[9999px] h-px w-px opacity-0" />
          <Field label="Your name">
            <input name="name" type="text" autocomplete="name" required autofocus maxlength={NAME_MAX} value={values.name} class={inputClass} />
          </Field>
          <Field label="Work email">
            <input name="email" type="email" autocomplete="email" required value={values.email} class={inputClass} />
          </Field>
          <Field label="Company name" hint="Next, you’ll pick your company’s Bike address.">
            <input name="company" type="text" autocomplete="organization" required maxlength={COMPANY_MAX} value={values.company} class={inputClass} />
          </Field>
          {error === NOT_INVITED ? (
            <ErrorText>
              {NOT_INVITED.replace(/contact us\.$/, "")}
              <a href="/contact" class={linkClass}>
                contact us
              </a>
              .
            </ErrorText>
          ) : error ? (
            <ErrorText>{error}</ErrorText>
          ) : null}
          <PrimaryButton>Create company</PrimaryButton>
        </form>
        <p class="m-0 text-center text-[13.5px] leading-normal text-muted">
          By continuing you agree to the{" "}
          <a href="https://bikeapp.si/terms" class={linkClass}>
            Terms
          </a>{" "}
          and{" "}
          <a href="https://bikeapp.si/privacy" class={linkClass}>
            Privacy policy
          </a>
          . Free while you set up; one price per company, not per person.
        </p>
        <AlreadyOnBike />
      </AuthPage>
    </Document>
  );
}

// 2a's live check under the address: Available, or why not.
function AddressCheck({ result }: { result: { ok: true } | { ok: false; reason: string } | null }) {
  return (
    <div id="address-check" class="min-h-[22px]">
      {result?.ok ? (
        <div class="flex items-center gap-2 text-[15px] text-success">
          <Icon name="check" size={14} />
          Available
        </div>
      ) : result ? (
        <div class="text-[15px] text-danger">{result.reason}</div>
      ) : null}
    </div>
  );
}

// 2a Pick your company's address and time zone.
function AddressPage({ suggested, zones, error, check }: { suggested: string; zones: { id: string; label: string }[]; error?: string; check: { ok: true } | { ok: false; reason: string } | null }) {
  return (
    <Document title="Pick your company’s address · Bike">
      <main class="flex min-h-screen flex-col items-center bg-white px-4 py-10">
        <section class="mt-10 flex w-[520px] max-w-full flex-col gap-[18px] rounded-[12px] border border-line bg-white p-8">
          <h1 class="m-0 text-xl font-semibold">Pick your company’s address</h1>
          <form method="post" action="/signup/address" class="flex flex-col gap-[18px]">
            <Field label="Address">
              <AddressInput name="address" value={suggested} domain={PUBLIC_DOMAIN} attrs={{ autofocus: true, "hx-get": "/signup/address/check", "hx-trigger": "input changed delay:300ms", "hx-target": "#address-check", "hx-swap": "outerHTML" }} />
            </Field>
            <AddressCheck result={check} />
            <Field label="Time zone">
              <select name="timeZone" class={inputClass}>
                {zones.map((z, i) => (
                  <option value={z.id} selected={i === 0}>
                    {z.label}
                  </option>
                ))}
              </select>
            </Field>
            {error ? <ErrorText class="text-left">{error}</ErrorText> : null}
            <PrimaryButton>Continue</PrimaryButton>
          </form>
        </section>
      </main>
    </Document>
  );
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const zoneOf = (form: FormData) => {
  const z = String(form.get("timeZone") ?? "");
  try {
    return z ? (new Intl.DateTimeFormat("en-US", { timeZone: z }), z) : "UTC";
  } catch {
    return "UTC";
  }
};
const secondsLeft = (p: Pending, now: Date) => 60 - Math.floor((now.getTime() - p.sentAt) / 1000);

async function waitingForAddress(c: Ctx, d: Deps) {
  const p = pending(c);
  const signup = p ? await signupForToken(d.sql, p.token) : null;
  return p && signup?.verifiedAt && !signup.completedAt ? { p, signup } : null;
}

export const hostedRoutes: RouteDef[] = [
  { method: "get", path: "/login", access: "root", handle: (c) => c.html(<RootLogin />) },
  {
    method: "post",
    path: "/login",
    access: "root",
    handle: async (c) => {
      const address = String((await c.req.formData()).get("address") ?? "").trim().toLowerCase();
      if (!/^[a-z0-9-]{1,30}$/.test(address)) return c.html(<RootLogin error="Please enter your company’s Bike address." />, 400);
      return c.redirect(workspaceUrl(address, "/login"), 303);
    },
  },
  // The home page's email comes along (?email=), filled in.
  {
    method: "get",
    path: "/signup",
    access: "root",
    handle: (c, d) => {
      rememberSource(c, d);
      return c.html(<SignupPage invite={c.req.query("invite") ?? null} startedAt={d.now().getTime()} values={{ name: "", email: (c.req.query("email") ?? "").trim().slice(0, 200), company: "" }} />);
    },
  },
  {
    method: "post",
    path: "/signup",
    access: "root",
    handle: async (c, d) => {
      const form = await c.req.formData();
      const values = { name: String(form.get("name") ?? ""), email: String(form.get("email") ?? "").trim().toLowerCase(), company: String(form.get("company") ?? "") };
      const invite = form.get("invite") ? String(form.get("invite")) : null;
      const timeZone = zoneOf(form);
      const now = d.now();
      const page = (error: string, status: 400 | 429 | 503) => c.html(<SignupPage invite={invite} startedAt={now.getTime()} values={values} error={error} />, status);
      if (botLike({ trap: String(form.get(TRAP_FIELD) ?? ""), started: String(form.get("started") ?? "") }, now)) return page(TRY_AGAIN, 400);
      const refused = checkSignupInput({ ...values, timeZone, invite });
      if (refused) return page(refused, 400);
      try {
        const started = await orUnsent(() => startSignup(d.sql, { ...values, timeZone, invite, source: sourceOf(c) }, requestMeta(c), now), () => null);
        if (!started) return page(UNSENT, 503);
        if (!started.ok) return page(`Too many codes. Try again in ${minutes(started.retryInMinutes)}.`, 429);
        setPending(c, d, { token: started.token, timeZone, sentAt: now.getTime() });
        return c.redirect("/signup/code", 303);
      } catch (e) {
        if (e instanceof AddressError) return page(e.message, 400);
        throw e;
      }
    },
  },
  {
    method: "get",
    path: "/signup/code",
    access: "root",
    handle: async (c, d) => {
      const p = pending(c);
      const signup = p ? await signupForToken(d.sql, p.token) : null;
      if (!p || !signup || signup.completedAt) return c.redirect("/signup", 303);
      if (signup.verifiedAt) return c.redirect("/signup/address", 303);
      return c.html(<CodePage company={signup.company} email={signup.email} state={{ status: "sent" }} secondsLeft={secondsLeft(p, d.now())} action="/signup/code" back="/signup" />);
    },
  },
  {
    method: "post",
    path: "/signup/code",
    access: "root",
    handle: async (c, d) => {
      const p = pending(c);
      const signup = p ? await signupForToken(d.sql, p.token) : null;
      if (!p || !signup || signup.completedAt) return c.redirect("/signup", 303);
      const form = await c.req.formData();
      const now = d.now();
      const page = (state: CodeState, sentAt = p.sentAt) =>
        c.html(<CodePage company={signup.company} email={signup.email} state={state} secondsLeft={secondsLeft({ ...p, sentAt }, now)} action="/signup/code" back="/signup" />, state.status === "sent" ? 200 : 400);
      const fresh = () => setPending(c, d, { ...p, sentAt: now.getTime() });
      return orUnsent(
        async () => {
          if (form.get("intent") === "resend") {
            const sent = await resendSignupCode(d.sql, p.token, requestMeta(c), p.timeZone, now);
            if (!sent.ok) return page({ status: "limited", retryInMinutes: sent.retryInMinutes });
            fresh();
            return page({ status: "sent" }, now.getTime());
          }
          const r = await checkSignupCode(d.sql, p.token, String(form.get("code") ?? ""), requestMeta(c), p.timeZone, now);
          if (r.ok) return c.redirect("/signup/address", 303);
          if (r.newCodeSent) {
            fresh();
            return page({ status: "sent" }, now.getTime());
          }
          if (r.triesLeft === null) return page({ status: "expired" });
          return page({ status: "wrong", triesLeft: r.triesLeft });
        },
        () => page({ status: "unsent" }),
      );
    },
  },
  {
    method: "get",
    path: "/signup/address",
    access: "root",
    handle: async (c, d) => {
      const w = await waitingForAddress(c, d);
      if (!w) return c.redirect("/signup", 303);
      const suggested = suggestAddress(w.signup.company);
      return c.html(<AddressPage suggested={suggested} zones={timeZoneOptions(w.p.timeZone)} check={suggested ? await addressAvailable(d.sql, suggested) : null} />);
    },
  },
  {
    // 2a's live check, as the address is typed.
    method: "get",
    path: "/signup/address/check",
    access: "root",
    partOf: "/signup/address",
    handle: async (c, d) => {
      if (!(await waitingForAddress(c, d))) {
        // A check still on its way when Continue made the company changes nothing: sending the page back to sign-up
        // then would take the person away from their new company.
        const p = pending(c);
        if (p && (await signupForToken(d.sql, p.token))?.completedAt) return c.body(null, 204);
        return c.body(null, 401, { "HX-Redirect": "/signup" });
      }
      const address = (c.req.query("address") ?? "").trim().toLowerCase();
      if (!address) return c.html(<AddressCheck result={null} />);
      const local = checkAddress(address);
      return c.html(<AddressCheck result={local.ok ? await addressAvailable(d.sql, address) : local} />);
    },
  },
  {
    method: "post",
    path: "/signup/address",
    access: "root",
    handle: async (c, d) => {
      const w = await waitingForAddress(c, d);
      if (!w) return c.redirect("/signup", 303);
      const form = await c.req.formData();
      const address = String(form.get("address") ?? "").trim().toLowerCase();
      const timeZone = zoneOf(form);
      try {
        const url = await finishSignup(d.sql, w.p.token, { address, timeZone }, requestMeta(c), d.now());
        deleteCookie(c, SIGNUP_COOKIE, { path: "/" });
        return c.redirect(url, 303);
      } catch (e) {
        if (!(e instanceof AddressError)) throw e;
        return c.html(<AddressPage suggested={address} zones={timeZoneOptions(timeZone)} error={e.message} check={null} />, 400);
      }
    },
  },
  ...siteRoutes,
  ...creditsRoutes,
];
