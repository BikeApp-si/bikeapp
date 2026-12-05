// TDS a company deducts on what it pays suppliers (0.7, A4), as data. From 1 April 2026 these are entries of the table
// in section 393(1) of the Income-tax Act, 2025; before that, the sections of the 1961 Act named beside them. The rate
// applies to the taxable value, without GST, when the bill shows GST apart (CBDT circular 23/2017).
// Checked Dec 5, 2026 against a practitioner's table of section 393 (taxguru.in, Mar 17, 2026), which says the rates
// stay as they were. Not yet checked against the Act's own text: the chartered accountant reviews them (plan.md §9c).
// Thresholds (what a supplier must be paid in a year before TDS applies) aren't applied in 0.7: the person posting the
// bill decides, and may change the amount.

export type TdsSection = { id: string; label: string; act2025: string; act1961: string; rate: number };

export const TDS_SECTIONS: TdsSection[] = [
  { id: "contractor_individual", label: "Contractor, an individual or HUF (1%)", act2025: "393(1) table 6(i)", act1961: "194C", rate: 100 },
  { id: "contractor", label: "Contractor, any other (2%)", act2025: "393(1) table 6(i)", act1961: "194C", rate: 200 },
  { id: "professional", label: "Professional fees (10%)", act2025: "393(1) table 6(iii)(b)", act1961: "194J", rate: 1000 },
  { id: "technical", label: "Technical services (2%)", act2025: "393(1) table 6(iii)(a)", act1961: "194J", rate: 200 },
  { id: "rent_building", label: "Rent of land, building or furniture (10%)", act2025: "393(1) table 2(ii)(b)", act1961: "194-I", rate: 1000 },
  { id: "rent_machinery", label: "Rent of plant or machinery (2%)", act2025: "393(1) table 2(ii)(a)", act1961: "194-I", rate: 200 },
  { id: "commission", label: "Commission or brokerage (2%)", act2025: "393(1) table 1(ii)", act1961: "194H", rate: 200 },
];

export const ACT_2025_FROM = "2026-04-01";
export const tdsSection = (id: string) => TDS_SECTIONS.find((s) => s.id === id) ?? null;

// Where a section sits on a date: "393(1) table 6(iii)(b)" from April 2026, "194J" before.
export const sectionOn = (s: TdsSection, date: string) => (date >= ACT_2025_FROM ? `Section ${s.act2025}` : `Section ${s.act1961}`);

// The TDS on a bill's taxable value at a section's rate, to the rupee (TDS is deducted in whole rupees).
export const tdsOn = (taxable: number, s: TdsSection | null) => (s ? Math.round((taxable * s.rate) / 10000 / 100) * 100 : 0);
