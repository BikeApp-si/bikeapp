// The website's own "Page not found" on bikeapp.si (Bike 1's site 404): in the site's look, with its header and footer,
// and the way back to the home page. A company's address keeps the card (web/pages/frame.tsx).
import type { Context } from "hono";
import { Band, Button, PageIntro, SitePage } from "./chrome.tsx";

export function SiteNotFound() {
  return (
    <SitePage title="Page not found · Bike">
      <PageIntro title="Page not found">There’s nothing at this address.</PageIntro>
      <Band style="text-align:center;padding-top:56px">
        <Button href="/">Go to bikeapp.si</Button>
      </Band>
    </SitePage>
  );
}

export const siteNotFound = (c: Context) => c.html(<SiteNotFound />, 404);
