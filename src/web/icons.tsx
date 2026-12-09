// Icons drawn on the server from lucide's shapes (pinned with Bike 1's lucide-react), so no icon set reaches the
// browser. An app's icon is stored by its lucide name ("file-pen-line"); an unknown name draws layout-grid.
import { icons } from "lucide";
import { SYSTEM_COLORS, type SystemPage } from "../lib/system-colors.ts";

type Node = [string, Record<string, string | number>][];
const shapes = icons as unknown as Record<string, Node>;

const pascal = (name: string) => name.replace(/(^|-)([a-z0-9])/g, (_, __, c: string) => c.toUpperCase());

export function Icon({ name, size = 16, color = "currentColor", strokeWidth = 1.8, label, class: cls }: { name: string; size?: number; color?: string; strokeWidth?: number; label?: string; class?: string }) {
  const node = shapes[pascal(name)] ?? shapes.LayoutGrid!;
  return (
    <svg xmlns="http://www.w3.org/2000/svg" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} stroke-width={strokeWidth} stroke-linecap="round" stroke-linejoin="round" {...(cls ? { class: cls } : {})} {...(label ? { role: "img", "aria-label": label } : { "aria-hidden": "true" })}>
      {node.map(([tag, attrs]) => {
        const El = tag as "path";
        return <El {...(attrs as Record<string, string>)} />;
      })}
    </svg>
  );
}

export const hasIcon = (name: string) => !!shapes[pascal(name)];

const SYSTEM_ICONS: Record<SystemPage, string> = {
  search: "search",
  home: "house",
  inbox: "inbox",
  chats: "message-circle",
  reports: "chart-column",
  dashboards: "gauge",
  accounts: "landmark",
  people: "users",
  audit: "scroll-text",
  ontology: "network",
  settings: "layout-grid",
};

// A system page's icon in its fixed colour, as the sidebar and the top bar show it (T1).
export function SystemIcon({ page, size = 16 }: { page: SystemPage; size?: number }) {
  return <Icon name={SYSTEM_ICONS[page]} size={size} color={SYSTEM_COLORS[page]} />;
}
