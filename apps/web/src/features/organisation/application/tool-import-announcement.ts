import { IMPORT_TEXT } from "./tool-import-list";
import type { ImportFlowState } from "./tool-import-flow";
import { importResultView } from "./tool-import-result";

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
      return "Recherche des connecteurs et plugins installés sur votre ordinateur…";
    case "importing":
      return "Import en cours…";
    case "ready": {
      const n = state.report.entries.length;
      if (n === 0) return IMPORT_TEXT.empty;
      return n === 1 ? "1 connecteur ou plugin trouvé" : `${n} connecteurs et plugins trouvés`;
    }
    case "done": {
      const view = importResultView(state.outcome, state.reply, state.secretsIssue ?? null);
      return `${view.partial ? "Import partiel" : "Import terminé"} : ${view.summary}`;
    }
  }
}
