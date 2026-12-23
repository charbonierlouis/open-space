/**
 * Palette fixe des couleurs d'agent proposées dans la fiche : celles du catalogue de recrutement et
 * de l'équipe de départ, plus quelques autres pour que deux agents d'un même bureau se distinguent.
 * Ce sont des `#rrggbb` en minuscules, déjà acceptés par la validation de `agent.ts`. Les noms
 * lisibles (« Bleu »…) sont un libellé de présentation, ils vivent dans l'UI.
 */
export const AGENT_COLORS: readonly string[] = [
  "#3b82f6", // catalogue
  "#8b5cf6", // catalogue
  "#f59e0b", // catalogue
  "#ec4899", // catalogue
  "#84cc16", // catalogue
  "#0f172a", // catalogue (Head of Engineering)
  "#1d4ed8", // catalogue (Lead front-end)
  "#7c3aed", // catalogue (Lead back-end)
  "#dc2626", // catalogue (sécurité)
  "#ea580c", // catalogue (DevOps)
  "#0e7490", // catalogue (architecte)
  "#059669", // catalogue (données)
  "#be185d", // catalogue (Head of Product)
  "#db2777", // catalogue (Product Manager)
  "#e11d48", // catalogue (Product Owner)
  "#ca8a04", // catalogue (Designer UX/UI)
  "#9333ea", // catalogue (stratège de chaîne)
  "#14b8a6", // catalogue (tendances)
  "#111827", // catalogue (formats courts)
  "#facc15", // catalogue (titres et miniatures)
  "#0ea5e9", // catalogue (community manager)
  "#64748b", // catalogue (montage)
  "#16a34a", // catalogue (partenariats)
  "#e76f51", // équipe de départ
  "#2a9d8f", // équipe de départ
  "#264653", // équipe de départ
  "#ef4444",
  "#06b6d4",
  "#6366f1",
  "#78716c",
];

/**
 * Couleur proposée à la copie d'un agent (#444) : toujours différente de celle de la source (sans
 * tenir compte de la casse), de préférence portée par aucun des agents donnés.
 */
export function proposeAgentColor(
  sourceColor: string,
  agents: readonly { readonly appearance: { readonly color: string } }[],
): string {
  const others = AGENT_COLORS.filter((color) => color !== sourceColor.toLowerCase());
  const used = new Set(agents.map((agent) => agent.appearance.color.toLowerCase()));
  return others.find((color) => !used.has(color)) ?? others[0]!;
}
