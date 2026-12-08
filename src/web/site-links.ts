// Where Bike's own links point (Bike 1's edition docsUrl and authFooter): the sidebar's Docs, and the links under the
// sign-in card. The open Bike's are here (Bike's docs on bikeapp.si, nothing under the card); the hosted service puts
// its own in place at start (the root address's Docs, Security, Privacy and Terms), so open code never imports hosted.
export type SiteLink = { label: string; href: string };
export type SiteLinks = { docs(): string | null; authFooter(): SiteLink[] };

const openLinks: SiteLinks = { docs: () => "https://bikeapp.si/docs", authFooter: () => [] };

let current: SiteLinks = openLinks;
export const siteLinks = (): SiteLinks => current;
// null puts the open Bike's back.
export function useSiteLinks(links: SiteLinks | null) {
  current = links ?? openLinks;
}
