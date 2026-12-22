/** Onglets de la barre du bas (#374) : ordre, libellés, onglet actif et pastilles. État d'UI pur. */
import type { PanelId } from "./open-panel";

export type NavTabId =
  "team" | "tasks" | "messages" | "offices" | "shop" | "workflows" | "deliverables" | "tools";

/** « Ordinateur relié » et « Réglages » : dans la barre sur grand écran, en haut sinon. */
export type ActiveTab = NavTabId | "computer" | "settings" | null;

export const NAV_TABS: readonly { readonly id: NavTabId; readonly label: string }[] = [
  { id: "team", label: "Équipe" },
  { id: "tasks", label: "Tâches" },
  { id: "messages", label: "Messages" },
  { id: "offices", label: "Bureaux" },
  { id: "shop", label: "Boutique" },
  { id: "workflows", label: "Workflows" },
  { id: "deliverables", label: "Livrables" },
  { id: "tools", label: "Outils" },
];

const TAB_OF_PANEL: Readonly<Record<PanelId, ActiveTab>> = {
  team: "team",
  tasks: "tasks",
  offices: "offices",
  build: "offices",
  shop: "shop",
  workflows: "workflows",
  routines: "workflows",
  deliverables: "deliverables",
  tools: "tools",
  connection: "computer",
  settings: "settings",
  day: null,
};

/** Une fenêtre ouverte prime sur la discussion, qui reste dessous. */
export function activeTab(panel: PanelId | null, chatOpen: boolean): ActiveTab {
  if (panel !== null) return TAB_OF_PANEL[panel];
  return chatOpen ? "messages" : null;
}

export function tabBadge(count: number): string | undefined {
  if (count <= 0) return undefined;
  return count > 99 ? "99+" : String(count);
}

export function teamTabLabel(agents: number): string {
  if (agents <= 0) return "Équipe";
  return `Équipe, ${agents} agent${agents > 1 ? "s" : ""}`;
}
