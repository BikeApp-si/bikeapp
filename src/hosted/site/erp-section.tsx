// Home version b, between Meet Bike and the ways section (Dec 9): Bike is an ERP, not a set of apps: what an ERP has that a set of
// apps doesn't, each said as Bike does it today, and who built it.

// Line icons (lucide's, drawn inline: the site loads no icon library).
const ICONS: Record<string, string[]> = {
  records: ["M3 5a9 3 0 1 0 18 0a9 3 0 1 0-18 0", "M3 5v14a9 3 0 0 0 18 0V5", "M3 12a9 3 0 0 0 18 0"],
  approvals: ["M9 12l2 2 4-4", "M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18"],
  ledger: ["M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z", "M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"],
  access: ["M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z", "M9 12l2 2 4-4"],
  rules: ["M18 18a3 3 0 1 0 0-6a3 3 0 1 0 0 6", "M6 9a3 3 0 1 0 0-6a3 3 0 1 0 0 6", "M6 21V9a9 9 0 0 0 9 9"],
  experts: ["M15.48 12.89 17 22l-5-3-5 3 1.52-9.11", "M12 2a6 6 0 1 0 0 12a6 6 0 1 0 0-12"],
  record: ["M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8", "M3 3v5h5", "M12 7v5l4 2"],
};

const Icon = ({ name }: { name: string }) => (
  <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="#1673D1" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    {ICONS[name]!.map((d) => (
      <path d={d} />
    ))}
  </svg>
);

// Titles only (Dec 9).
const CARDS: { icon: string; title: string }[] = [
  { icon: "records", title: "One record of your company" },
  { icon: "approvals", title: "Approvals in the work itself" },
  { icon: "ledger", title: "A real ledger" },
  { icon: "access", title: "Roles and scope" },
  { icon: "rules", title: "Work that crosses apps" },
  { icon: "record", title: "Every change on record" },
];

export function ErpSection() {
  return (
    <section class="wsec" id="erp">
      <div class="wrap">
        <h2 class="h2">Yes, it’s an ERP. <span class="grad">Not a set of apps.</span></h2>
        <div class="safe">
          {CARDS.map((c) => (
            <div class="scard erpcard">
              <Icon name={c.icon} />
              <p class="sh">{c.title}</p>
            </div>
          ))}
          <div class="scard erpcard erpwide">
            <Icon name="experts" />
            <p class="sh">Built by ERP experts</p>
          </div>
        </div>
      </div>
    </section>
  );
}

// After it (Dec 9): "Meet Bike", with one large screenshot of the app.
export function MeetBike() {
  return (
    <section class="meet" id="meet">
      <div class="wrap" style="text-align:center">
        <h2 class="big meeth"><span class="bold">Meet Bike</span></h2>
        <p class="waylead">Every app your company runs on, in one place: its rows, its steps and its records, with the people, the approvals and the books behind them.</p>
        <p class="meetline">An afternoon to build your custom ERP. <span class="grad">Runs without AI.</span></p>
        <p class="meetsmall">$0.15 and 40 seconds an app, once. Point and click keeps your AI bill near zero. <a href="/minimum-ai">Know how →</a></p>
        <div class="win meetwin">
          <div class="winbar"><i></i><i></i><i></i><span>fernwood.bikeapp.si/a/contracts</span></div>
          <a href="/site/app-record.jpg" data-zoom aria-label="Bike: customer contracts as a table, with Lumen Retail’s record open beside it: its step, details, dates and documents (opens larger)">
            <img src="/site/app-record.jpg" alt="Bike: customer contracts as a table, with Lumen Retail’s record open beside it: its step, details, dates and documents" loading="lazy" style="display:block;width:100%;height:auto" />
          </a>
        </div>
      </div>
    </section>
  );
}
