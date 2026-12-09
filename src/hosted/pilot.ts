// Who may create a company, and where questions go (Bike 1's hosted/pilot.ts).

// Questions come here (Terms, Privacy, and when an email can't be sent).
export const PILOT_EMAIL = "pilot@bikeapp.si";

// Who may create a company: SIGNUP_ALLOWLIST, "*" for anyone (production since Nov 22) or a list of founders' work
// emails, comma-separated. Unset, sign-up is open in development and tests and closed in production, so a missing
// setting never opens it to everyone by mistake.
export function maySignUp(email: string, env: Record<string, string | undefined> = process.env): boolean {
  const list = env.SIGNUP_ALLOWLIST;
  if (list === undefined) return env.NODE_ENV !== "production";
  const allowed = list.split(",").map((e) => e.trim().toLowerCase()).filter(Boolean);
  return allowed.includes("*") || allowed.includes(email.trim().toLowerCase());
}

// Shown only while SIGNUP_ALLOWLIST is a list; the sign-up form links "contact us" to /contact.
export const NOT_INVITED = "Bike isn’t open to this email yet. To ask about it, contact us.";

// Trial links (M10b): SIGNUP_INVITES lists their codes, comma-separated ("demo-q4w8z1"). A link with a listed
// code lets any email create a company; taking the code off the list ends the link. Codes ignore case.
export function trialCode(code: string | null | undefined, env: Record<string, string | undefined> = process.env): string | null {
  const c = code?.trim().toLowerCase();
  if (!c) return null;
  const list = (env.SIGNUP_INVITES ?? "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
  return list.includes(c) ? c : null;
}

// What a trial company records (the cost report, the Audit log): the code without its random end, "yc".
export const trialLabel = (code: string) => (code.lastIndexOf("-") > 0 ? code.slice(0, code.lastIndexOf("-")) : code);

export const TRIAL_ENDED = `This invite link is no longer active. To join the pilot, write to ${PILOT_EMAIL}.`;
