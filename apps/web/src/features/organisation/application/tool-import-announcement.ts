import { buildClaudeDesktopGroup } from "./claude-desktop-import-list";
import { EMPTY_IMPORT_SELECTION, IMPORT_TEXT } from "./tool-import-list";
import type { ImportFlowState } from "./tool-import-flow";
import { importResultView } from "./tool-import-result";

/** « Confirmez l'ajout de « <nom> » sur votre ordinateur » : l'accord se donne sur l'ordinateur. */
export const confirmAddition = (name: string) =>
  `Confirmez l'ajout de « ${name} » sur votre ordinateur`;

/**
 * Texte de la région vocale PERMANENTE de la boîte d'import : une région `role="status"` insérée avec
 * son texte n'est pas annoncée, il faut qu'elle existe déjà et que son texte change. L'état
 * « indisponible » reste vide : son alerte porte déjà le message.
 */
export function importAnnouncement(state: ImportFlowState): string {
  switch (state.phase) {
    case "idle":
    case "unavailable":
      return "";
    case "loading":
      return state.desktop
        ? "Recherche des plugins et des connecteurs sur votre ordinateur…"
        : "Recherche des plugins installés sur votre ordinateur…";
    case "importing":
      return state.waiting ? confirmAddition(state.waiting) : "Import en cours…";
    case "ready": {
      const n = state.report.entries.length;
      const plugins =
        n === 0 ? IMPORT_TEXT.empty : n === 1 ? "1 plugin trouvé" : `${n} plugins trouvés`;
      if (state.desktop && state.desktop.state !== "ok") {
        const group = buildClaudeDesktopGroup({
          desktop: state.desktop,
          connectorNames: [],
          selection: EMPTY_IMPORT_SELECTION,
        });
        const text = group.states[0]?.text;
        return text ? `${plugins}. ${text}` : plugins;
      }
      const found = state.desktop?.state === "ok" ? state.desktop.entries.length : 0;
      if (found === 0) return plugins;
      const connectors =
        found === 1
          ? "1 connecteur de Claude Desktop trouvé"
          : `${found} connecteurs de Claude Desktop trouvés`;
      return `${plugins}, ${connectors}`;
    }
    case "done": {
      const view = importResultView(state.outcome, state.desktop);
      return `${view.partial ? "Import partiel" : "Import terminé"} : ${view.summary}`;
    }
  }
}
