// Customers or suppliers (Bike 1's components/accounts/parties.tsx, A3 and A4): each with its tax number, its region
// and what it owes us or we owe it. A name opens it in the side panel to change, for the books' posters; a party is
// put away, never removed, so its old documents still read.
import type { Party } from "../../books/parties.ts";
import { countryChoices, currencyChoices } from "../../lib/places.ts";
import { cn, inputClass } from "../kit.tsx";
import { CHECK, Grid, Head, ROW } from "../table/grid.tsx";
import { Field, OUTLINED, PanelFoot, PRIMARY, Side } from "./kit.tsx";
import { cash, type Look } from "./look.ts";
import { capital, type SideWords } from "./side.ts";

// What's owed in the party's own currency, then in any other its documents are in.
const owedText = (p: Party, look: Look) =>
  Object.entries(p.owedIn)
    .sort(([a], [b]) => (a === p.currency ? -1 : b === p.currency ? 1 : a.localeCompare(b)))
    .map(([cur, n]) => cash(n, cur, look.f))
    .join(" · ");

export function PartyList({ s, parties, canPost, look }: { s: SideWords; parties: Party[]; canPost: boolean; look: Look }) {
  const regionName = (code: string) => look.regions.find((r) => r.code === code)?.name ?? "";
  return (
    <Grid label={s.Parties}>
      <thead>
        <tr>
          <th class={CHECK} />
          <Head icon="user">Name</Head>
          <Head icon="hash">{look.partyTaxNumber}</Head>
          {look.regions.length ? <Head icon="map-pin">{capital(look.regionWord)}</Head> : null}
          <Head icon="globe">Country</Head>
          <Head icon="coins" right>
            {s.owed}
          </Head>
        </tr>
      </thead>
      <tbody>
        {parties.map((p) => (
          <tr class={cn(ROW, !p.active && "text-muted")}>
            <td class={CHECK} />
            <td>
              {canPost ? (
                <a href={`${s.base}/parties?party=${p.id}`} class="font-medium hover:underline">
                  {p.name}
                </a>
              ) : (
                <span class="font-medium">{p.name}</span>
              )}
              {p.active ? null : <span class="ml-2 text-[14px] text-muted">Put away</span>}
            </td>
            <td class="w-48 tabular-nums">{p.taxNumber}</td>
            {look.regions.length ? <td class="w-56">{regionName(p.region)}</td> : null}
            <td class="w-40">{p.country ? (countryChoices().find((c) => c.id === p.country)?.label ?? p.country) : ""}</td>
            <td class="w-48 text-right tabular-nums">{owedText(p, look)}</td>
          </tr>
        ))}
      </tbody>
    </Grid>
  );
}

// Add or change a customer or supplier: its name, tax number (which sets its region and its own number, where the pack
// says so), region, own number, country, currency, address and email; a supplier also the section its bills are
// withheld under.
export function PartyPanel({ s, party, look, close }: { s: SideWords; party: Party | null; look: Look; close: string }) {
  const v = party;
  return (
    <Side label={party ? party.name : `Add ${s.party}`} close={close}>
      <form hx-post={`${s.base}/parties/save`} hx-swap="none" class="flex flex-1 flex-col gap-4 overflow-auto px-6 py-5">
        {party ? <input type="hidden" name="id" value={party.id} /> : null}
        <Field label="Name">
          <input name="name" value={v?.name ?? ""} class={inputClass} autofocus autocomplete="off" />
        </Field>
        <Field label={look.partyTaxNumber}>
          <input name="taxNumber" value={v?.taxNumber ?? ""} class={cn(inputClass, "uppercase")} autocomplete="off" />
        </Field>
        {look.regions.length ? (
          <Field label={capital(look.regionWord)}>
            <select name="region" class={inputClass}>
              <option value="">Pick a {look.regionWord}</option>
              {look.regions.map((r) => (
                <option value={r.code} selected={r.code === v?.region}>
                  {r.name}
                </option>
              ))}
            </select>
          </Field>
        ) : null}
        {look.partyOwn ? (
          <Field label={look.partyOwn}>
            <input name="ownNumber" value={v?.ownNumber ?? ""} class={cn(inputClass, "uppercase")} autocomplete="off" />
          </Field>
        ) : null}
        {s.party === "supplier" && look.withholding ? (
          <Field label={`${look.withholding.name} section`}>
            <select name="withholdingSection" class={inputClass}>
              <option value="">No {look.withholding.name}</option>
              {look.withholding.sections.map((t) => (
                <option value={t.id} selected={t.id === v?.withholdingSection}>
                  {t.label}
                </option>
              ))}
            </select>
          </Field>
        ) : null}
        <div class="flex gap-3">
          <div class="flex-1">
            <Field label="Country">
              <select name="country" class={inputClass}>
                <option value="">The company's</option>
                {countryChoices().map((c) => (
                  <option value={c.id} selected={c.id === v?.country}>
                    {c.label}
                  </option>
                ))}
              </select>
            </Field>
          </div>
          <div class="flex-1">
            <Field label="Currency">
              <select name="currency" class={inputClass}>
                <option value="">The company's</option>
                {currencyChoices().map((c) => (
                  <option value={c.id} selected={c.id === v?.currency}>
                    {c.label}
                  </option>
                ))}
              </select>
            </Field>
          </div>
        </div>
        <Field label="Address">
          <input name="address" value={v?.address ?? ""} class={inputClass} autocomplete="off" />
        </Field>
        <Field label="Email">
          <input name="email" type="email" value={v?.email ?? ""} class={inputClass} autocomplete="off" />
        </Field>
        <PanelFoot>
          {party ? (
            <button type="button" class={cn(OUTLINED, "mr-auto")} hx-post={`${s.base}/parties/save`} hx-vals={JSON.stringify({ id: party.id, active: party.active ? "no" : "yes", only: "active" })} hx-swap="none">
              {party.active ? "Put away" : "Use again"}
            </button>
          ) : null}
          <a href={close} class={OUTLINED}>
            Cancel
          </a>
          <button type="submit" class={PRIMARY}>
            {party ? "Save" : "Add"}
          </button>
        </PanelFoot>
      </form>
    </Side>
  );
}
