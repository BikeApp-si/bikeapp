// USA states (plan §9j, Accounts): each state's (and DC's) statewide base sales tax rate and its economic-nexus
// threshold for remote sellers, as data. Figures were checked on 2026-12-07 against each state's own revenue
// department pages (cited in `source`), cross-checked with the Tax Foundation table of state rates as of July 1, 2026.
// Local (county, city, district) rates are entered by the company; they are not in this table.
//
// Notes on the figures:
// - `rate` is in hundredths of a per cent. Four states' rates are not whole hundredths (Minnesota 6.875%, Missouri
//   4.225%, New Jersey 6.625%, New Mexico 4.875%), so their values carry a half.
// - California, Utah and Virginia levy a local tax at a uniform rate everywhere in the state; it is counted here,
//   as the state departments quote it: California 7.25% (6% state + 1.25% local), Utah 6.10% (4.85% state + 1.25%
//   local), Virginia 5.3% (4.3% state + 1% local).
// - Hawaii's is the general excise tax and New Mexico's the gross receipts tax: both are on the seller, with a broad base.
// - Many department pages refuse automated reading; for those the figure was read from the department's own page text
//   as quoted in a search restricted to the department's site. These are marked "(read from search excerpt)".
// - Not confirmed from a revenue department page: Wyoming's threshold (from the 2024 law, HB 197, which repealed the
//   200-transaction test from July 1, 2024; the department's FAQ gives only the rate). Alaska's threshold comes from
//   the Alaska Remote Seller Sales Tax Commission, which is not a state department.
// - Changes in 2025–2026: Louisiana 4.45% → 5% (Jan 1, 2025); Utah dropped its 200-transaction test (Jul 1, 2025);
//   Illinois dropped it (Jan 1, 2026); Kentucky dropped it (Aug 1, 2026); Alaska's commission dropped it (Jan 1, 2025).
//   DC's planned rise to 6.5% (Oct 2025) and 7% (Oct 2026) was postponed: 6% through Sep 30, 2027, then 7%.
// - Coming: South Dakota's 4.2% ends on June 30, 2027 (back to 4.5% from July 1, 2027); DC goes to 7% on Oct 1, 2027.
//   A New Jersey bill (S711) to drop its 200-transaction test had not been enacted when checked.

export type UsState = {
  code: string;
  name: string;
  rate: number; // hundredths of a per cent: 7.25% = 725; 0 where there is no statewide sales tax
  nexus: { sales: number | null; transactions: number | null; note?: string } | null; // null where there is no sales tax
  source: string; // the official state revenue department page used
};

export const US_STATES: UsState[] = [
  { code: "AL", name: "Alabama", rate: 400, nexus: { sales: 250000, transactions: null, note: "More than $250,000 in the previous calendar year" }, source: "https://www.revenue.alabama.gov/sales-use/simplified-sellers-use-tax-ssut/" },
  { code: "AK", name: "Alaska", rate: 0, nexus: null, source: "https://arsstc.org/business-sellers/" },
  // Alaska has no state sales tax. Local governments in the Alaska Remote Seller Sales Tax Commission apply $100,000 in
  // gross sales into Alaska (current or previous calendar year); the 200-transaction test was removed Jan 1, 2025.
  { code: "AZ", name: "Arizona", rate: 560, nexus: { sales: 100000, transactions: null, note: "More than $100,000 in the current or previous calendar year" }, source: "https://azdor.gov/business/transaction-privilege-tax/retail-sales-subject-tpt/out-state-sellers/economic-threshold" }, // read from search excerpt
  { code: "AR", name: "Arkansas", rate: 650, nexus: { sales: 100000, transactions: 200, note: "More than $100,000 or 200 transactions, current or previous calendar year" }, source: "https://www.dfa.arkansas.gov/office/taxes/excise-tax-administration/sales-use-tax/remote-sellers/" },
  { code: "CA", name: "California", rate: 725, nexus: { sales: 500000, transactions: null, note: "More than $500,000 in the current or preceding calendar year" }, source: "https://cdtfa.ca.gov/industry/wayfair/" },
  { code: "CO", name: "Colorado", rate: 290, nexus: { sales: 100000, transactions: null, note: "More than $100,000 in the current or previous calendar year" }, source: "https://tax.colorado.gov/out-of-state-businesses" },
  { code: "CT", name: "Connecticut", rate: 635, nexus: { sales: 100000, transactions: 200, note: "Both: $100,000 and 200 transactions, in the 12 months ending September 30" }, source: "https://portal.ct.gov/DRS/Nexus/Sales-and-Use-Taxes---Nexus" }, // read from search excerpt
  { code: "DE", name: "Delaware", rate: 0, nexus: null, source: "https://revenue.delaware.gov/frequently-asked-questions/gross-receipts-tax-faqs/" },
  { code: "DC", name: "District of Columbia", rate: 600, nexus: { sales: 100000, transactions: 200, note: "More than $100,000 or more than 200 transactions, current or previous calendar year. The rate goes to 7% on Oct 1, 2027" }, source: "https://otr.cfo.dc.gov/release/notice-oct-1-2026-tax-changes" },
  { code: "FL", name: "Florida", rate: 600, nexus: { sales: 100000, transactions: null, note: "More than $100,000 of taxable remote sales in the previous calendar year" }, source: "https://floridarevenue.com/taxes/taxesfees/Pages/sales_tax.aspx" }, // read from search excerpt
  { code: "GA", name: "Georgia", rate: 400, nexus: { sales: 100000, transactions: 200, note: "More than $100,000 or 200 transactions, current or previous calendar year" }, source: "https://dor.georgia.gov/document/document-sut-pb/sut-2019-02/download" }, // read from search excerpt
  { code: "HI", name: "Hawaii", rate: 400, nexus: { sales: 100000, transactions: 200, note: "General excise tax. $100,000 or 200 transactions, current or preceding calendar year" }, source: "https://tax.hawaii.gov/get/" }, // read from search excerpt
  { code: "ID", name: "Idaho", rate: 600, nexus: { sales: 100000, transactions: null, note: "More than $100,000 in the current or previous calendar year" }, source: "https://tax.idaho.gov/taxes/sales-use/guides-for-certain-groups/online-sellers/online-guide/" },
  { code: "IL", name: "Illinois", rate: 625, nexus: { sales: 100000, transactions: null, note: "$100,000 in the preceding 12 months, checked each quarter. The 200-transaction test ended Jan 1, 2026" }, source: "https://tax.illinois.gov/research/publications/bulletins/fy-2026-12.html" }, // read from search excerpt
  { code: "IN", name: "Indiana", rate: 700, nexus: { sales: 100000, transactions: null, note: "More than $100,000 in the current or previous calendar year" }, source: "https://www.in.gov/dor/i-am-a/business-corp/remote-sellers/" }, // read from search excerpt
  { code: "IA", name: "Iowa", rate: 600, nexus: { sales: 100000, transactions: null, note: "$100,000 in the current or previous calendar year" }, source: "https://revenue.iowa.gov/remote-sellers" },
  { code: "KS", name: "Kansas", rate: 650, nexus: { sales: 100000, transactions: null, note: "More than $100,000 in the current or previous calendar year" }, source: "https://www.ksrevenue.gov/faqs-taxsales.html" }, // read from search excerpt
  { code: "KY", name: "Kentucky", rate: 600, nexus: { sales: 100000, transactions: null, note: "More than $100,000 in the current or previous calendar year. The 200-transaction test ended Aug 1, 2026" }, source: "https://revenue.ky.gov/News/Publications/Sales%20Tax%20Newsletters/Sales%20Tax%20Facts%20-%20Summer%202026.pdf" }, // read from search excerpt
  { code: "LA", name: "Louisiana", rate: 500, nexus: { sales: 100000, transactions: null, note: "More than $100,000 in the current or previous calendar year" }, source: "https://revenue.louisiana.gov/tax-education-and-faqs/faqs/sales-tax-reform/what-is-the-state-sales-tax-rate/" },
  // Louisiana: 5% since Jan 1, 2025 (was 4.45%). The 200-transaction test was removed by Act 15 of 2023; some state
  // pages still list it.
  { code: "ME", name: "Maine", rate: 550, nexus: { sales: 100000, transactions: null, note: "More than $100,000 in the current or previous calendar year" }, source: "https://www.maine.gov/revenue/taxes/sales-use-service-provider-tax/guidance-documents/remote-sellers" }, // read from search excerpt
  { code: "MD", name: "Maryland", rate: 600, nexus: { sales: 100000, transactions: 200, note: "More than $100,000 or 200 transactions, current or previous calendar year" }, source: "https://www.marylandcomptroller.gov/legal-library/tb-30-jun-2025.html" }, // read from search excerpt
  { code: "MA", name: "Massachusetts", rate: 625, nexus: { sales: 100000, transactions: null, note: "More than $100,000 in the current or previous calendar year" }, source: "https://www.mass.gov/info-details/remote-seller-and-marketplace-facilitator-faqs" }, // read from search excerpt
  { code: "MI", name: "Michigan", rate: 600, nexus: { sales: 100000, transactions: 200, note: "More than $100,000 or 200 transactions in the previous calendar year" }, source: "https://www.michigan.gov/taxes/business-taxes/sales-use-tax/information/remote-seller-faq" }, // read from search excerpt
  { code: "MN", name: "Minnesota", rate: 687.5, nexus: { sales: 100000, transactions: 200, note: "More than $100,000 or 200 retail sales in the prior 12 months" }, source: "https://www.revenue.state.mn.us/sales-tax-faqs-remote-sellers" },
  { code: "MS", name: "Mississippi", rate: 700, nexus: { sales: 250000, transactions: null, note: "More than $250,000 in any 12-month period" }, source: "https://www.dor.ms.gov/business/sales-use-tax/sales-tax-rates" }, // read from search excerpt
  { code: "MO", name: "Missouri", rate: 422.5, nexus: { sales: 100000, transactions: null, note: "$100,000 of taxable sales in the preceding 12 months, checked each quarter" }, source: "https://dor.mo.gov/faq/taxation/business/remote-seller-and-marketplace-facilitator.html" }, // read from search excerpt
  { code: "MT", name: "Montana", rate: 0, nexus: null, source: "https://revenue.mt.gov/taxes/general-sales-tax" },
  { code: "NE", name: "Nebraska", rate: 550, nexus: { sales: 100000, transactions: 200, note: "More than $100,000 or 200 transactions, current or previous calendar year" }, source: "https://revenue.nebraska.gov/about/frequently-asked-questions/remote-seller-and-marketplace-facilitator-faqs" },
  { code: "NV", name: "Nevada", rate: 685, nexus: { sales: 100000, transactions: 200, note: "More than $100,000 or 200 transactions, current or previous calendar year" }, source: "https://tax.nv.gov/faqs/marketplace-facilitator-seller-faqs/remote-sellers-wayfair-decision/" },
  { code: "NH", name: "New Hampshire", rate: 0, nexus: null, source: "https://www.revenue.nh.gov/faq/does-new-hampshire-have-sales-tax" },
  { code: "NJ", name: "New Jersey", rate: 662.5, nexus: { sales: 100000, transactions: 200, note: "More than $100,000 or 200 transactions, current or previous calendar year" }, source: "https://www.nj.gov/treasury/taxation/remotesellers.shtml" },
  { code: "NM", name: "New Mexico", rate: 487.5, nexus: { sales: 100000, transactions: null, note: "Gross receipts tax. $100,000 of taxable gross receipts in the previous calendar year" }, source: "https://www.tax.newmexico.gov/businesses/gross-receipts-overview/" },
  { code: "NY", name: "New York", rate: 400, nexus: { sales: 500000, transactions: 100, note: "Both: more than $500,000 and more than 100 sales, in the preceding four sales tax quarters" }, source: "https://www.tax.ny.gov/pubs_and_bulls/publications/sales/nexus.htm" },
  { code: "NC", name: "North Carolina", rate: 475, nexus: { sales: 100000, transactions: null, note: "More than $100,000 in the current or previous calendar year" }, source: "https://www.ncdor.gov/taxes-forms/sales-and-use-tax/remote-sales/frequently-asked-questions-remote-sales" },
  { code: "ND", name: "North Dakota", rate: 500, nexus: { sales: 100000, transactions: null, note: "More than $100,000 of taxable sales in the current or previous calendar year" }, source: "https://www.tax.nd.gov/business/sales-and-use-tax" }, // read from search excerpt
  { code: "OH", name: "Ohio", rate: 575, nexus: { sales: 100000, transactions: 200, note: "More than $100,000 or 200 transactions, current or previous calendar year" }, source: "https://tax.ohio.gov/help-center/faqs/sales-and-use-tax-substantial-nexus-and-marketplace-facilitator/sales-and-use-tax-substantial-nexus" }, // read from search excerpt
  { code: "OK", name: "Oklahoma", rate: 450, nexus: { sales: 100000, transactions: null, note: "More than $100,000 of taxable sales in the current or preceding calendar year" }, source: "https://oklahoma.gov/tax/helpcenter/businesses.html" }, // read from search excerpt
  { code: "OR", name: "Oregon", rate: 0, nexus: null, source: "https://www.oregon.gov/dor/programs/businesses/pages/sales-tax.aspx" },
  { code: "PA", name: "Pennsylvania", rate: 600, nexus: { sales: 100000, transactions: null, note: "More than $100,000 in the previous 12 months" }, source: "https://www.pa.gov/agencies/revenue/resources/tax-types-and-information/sales-use-and-hotel-occupancy-tax/online-retailers" }, // read from search excerpt
  { code: "RI", name: "Rhode Island", rate: 700, nexus: { sales: 100000, transactions: 200, note: "$100,000 or 200 transactions in the previous calendar year" }, source: "https://tax.ri.gov/tax-sections/sales-excise-taxes/remote-sellers" }, // read from search excerpt
  { code: "SC", name: "South Carolina", rate: 600, nexus: { sales: 100000, transactions: null, note: "More than $100,000 in the current or previous calendar year" }, source: "https://dor.sc.gov/sales-use-tax-index/sales-tax/remote-sellers" },
  { code: "SD", name: "South Dakota", rate: 420, nexus: { sales: 100000, transactions: null, note: "More than $100,000 in the current or previous calendar year. The rate returns to 4.5% on July 1, 2027" }, source: "https://dor.sd.gov/businesses/taxes/sales-use-tax/" },
  { code: "TN", name: "Tennessee", rate: 700, nexus: { sales: 100000, transactions: null, note: "$100,000 in the previous 12 months" }, source: "https://www.tn.gov/revenue/taxes/sales-and-use-tax.html" }, // read from search excerpt
  { code: "TX", name: "Texas", rate: 625, nexus: { sales: 500000, transactions: null, note: "$500,000 in the preceding 12 calendar months" }, source: "https://comptroller.texas.gov/taxes/sales/remote-sellers-marketplace-faq.php" },
  { code: "UT", name: "Utah", rate: 610, nexus: { sales: 100000, transactions: null, note: "More than $100,000 in the current or previous calendar year. The 200-transaction test ended July 1, 2025" }, source: "https://tax.utah.gov/business/sales-tax/other-sales-tax/out-of-state-remote-sellers/" }, // read from search excerpt
  { code: "VT", name: "Vermont", rate: 600, nexus: { sales: 100000, transactions: 200, note: "$100,000 or 200 transactions in the preceding 12 months, checked each quarter" }, source: "https://tax.vermont.gov/business-and-corp/sales-and-use-tax/wayfair/faqs" }, // read from search excerpt
  { code: "VA", name: "Virginia", rate: 530, nexus: { sales: 100000, transactions: 200, note: "More than $100,000 or 200 transactions, current or previous calendar year" }, source: "https://www.tax.virginia.gov/remote-sellers-marketplace-facilitators-economic-nexus" },
  { code: "WA", name: "Washington", rate: 650, nexus: { sales: 100000, transactions: null, note: "More than $100,000 in the current or previous calendar year" }, source: "https://dor.wa.gov/taxes-rates/retail-sales-tax/marketplace-fairness-leveling-playing-field/remote-sellers" },
  { code: "WV", name: "West Virginia", rate: 600, nexus: { sales: 100000, transactions: 200, note: "$100,000 or 200 transactions in the previous calendar year, or the current year once reached" }, source: "https://tax.wv.gov/business/salesandusetax/ecommerce/remotesellers/Pages/RemoteSellersAndWestVirginiaTax.aspx" },
  { code: "WI", name: "Wisconsin", rate: 500, nexus: { sales: 100000, transactions: null, note: "More than $100,000 in the current or previous calendar year" }, source: "https://www.revenue.wi.gov/Pages/Businesses/remote-sellers.aspx" },
  { code: "WY", name: "Wyoming", rate: 400, nexus: { sales: 100000, transactions: null, note: "More than $100,000 in the current or preceding calendar year" }, source: "https://excise-tax-div.wyo.gov/general-administrative/excise-tax-faqs" },
];

export const US_STATES_CHECKED = "2026-12-07";
