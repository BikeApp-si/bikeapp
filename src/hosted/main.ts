// The hosted service (bikeapp.si): the open Bike's pages plus sign-up on the root address, and AI credits in place
// of the open Bike's own key and monthly cap.
import { useAiEdition } from "../ai/edition.ts";
import { start } from "../main.ts";
import { creditsOf, hostedAi } from "./ai/credits.ts";
import { useCreditsRing } from "../web/credits-ring.ts";
import { hostedRoutes } from "./web.tsx";
import { siteNotFound } from "./site/not-found.tsx";
import { rootUrl } from "../web/host.ts";
import { useSiteLinks } from "../web/site-links.ts";

useAiEdition(hostedAi);
// The AI credits ring in an admin's sidebar.
useCreditsRing(async (sql, company, now) => {
  const c = await creditsOf(sql, company, now);
  return { left: c.left, total: c.allowance + c.granted };
});
// The docs and the sign-in card's links on the root address, whichever address the page is on.
useSiteLinks({
  docs: () => rootUrl("/docs"),
  authFooter: () => [
    { label: "Security", href: rootUrl("/security") },
    { label: "Privacy", href: rootUrl("/privacy") },
    { label: "Terms", href: rootUrl("/terms") },
  ],
});
await start({ hosted: { routes: hostedRoutes, notFound: siteNotFound } });
