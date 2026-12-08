import {
  needsUpdateScreen,
  canRequestUpdate,
  isRestarting,
  type BridgeState,
} from "../domain/connection-state";
import { isUpdateInFlight } from "../domain/bridge-update";

export const UPDATE_REQUIRED_TITLE = "Une mise à jour de l'assistant est nécessaire";

/**
 * Commandes à lancer pour mettre à jour l'assistant en ligne de commande. Du code à copier, pas
 * des libellés : elles échappent au contrôle de vocabulaire. UNE seule constante à changer le jour
 * où `npx open-space-bridge@latest` sera publié.
 */
export const MANUAL_UPDATE_COMMAND = "git pull && pnpm install";
export const RESTART_COMMAND = "pnpm dev";

export interface UpdateRequiredView {
  title: string;
  message: string;
  /** Avancement ou issue de la dernière demande ; `null` au repos. */
  progress: string | null;
  /** Bouton « Mettre à jour maintenant » (application de bureau) ; `null` si inutile ou impossible. */
  updateButton: { label: string; disabled: boolean } | null;
  /** Des agents travaillent : confirmation avant de les interrompre. */
  confirmation: { message: string; confirmLabel: string } | null;
  /** Marche à suivre en ligne de commande ; `null` si la mise à jour passe par le bouton. */
  manual: {
    intro: string;
    command: string;
    restartIntro: string;
    restartCommand: string;
  } | null;
}

const MESSAGES = {
  protocol:
    "L'assistant installé sur votre ordinateur est trop ancien pour cette version d'Open Space.",
  security_minimum:
    "L'assistant installé sur votre ordinateur n'est plus accepté pour des raisons de sécurité : mettez-le à jour pour continuer.",
} as const;

const MANUAL = {
  intro: "Dans le Terminal, à la racine du projet, lancez :",
  restartIntro: "Puis relancez l'assistant :",
} as const;

function agentsText(count: number): string {
  return count === 1
    ? "1 agent travaille, il sera interrompu."
    : `${count} agents travaillent, ils seront interrompus.`;
}

function progressText(state: BridgeState): string | null {
  const update = state.update;
  switch (update.phase) {
    case "idle":
      // Session de maintenance expirée (connexion fermée) : le bouton a disparu, on l'explique.
      return state.status === "update_required" && !state.maintenance
        ? "Rechargez la page pour réessayer, ou utilisez la commande ci-dessous."
        : null;
    case "busy":
      return null;
    case "requesting":
    case "checking":
      return "Recherche de la mise à jour…";
    case "downloading":
      return `Téléchargement : ${update.percent} %`;
    case "installing":
      return "Redémarrage…";
    case "up_to_date":
      return "Aucune mise à jour n'a été trouvée.";
    case "unsupported":
      return "La mise à jour automatique n'est pas possible ici : suivez la marche à suivre ci-dessous.";
    case "failed":
      return "La mise à jour a échoué : réessayez, ou suivez la marche à suivre ci-dessous.";
  }
}

/**
 * Écran « Une mise à jour de l'assistant est nécessaire » (remplace « Versions différentes »).
 * Application de bureau : bouton ; ligne de commande : la commande ; mode inconnu (assistant ancien) :
 * les deux. La commande reste proposée si le bouton est impossible ou si la mise à jour a échoué.
 */
export function updateRequiredView(state: BridgeState): UpdateRequiredView | null {
  if (!needsUpdateScreen(state)) return null;
  const title = UPDATE_REQUIRED_TITLE;
  if (isRestarting(state)) {
    return {
      title,
      message: MESSAGES[state.updateCause ?? "protocol"],
      progress: "Redémarrage…",
      updateButton: null,
      confirmation: null,
      manual: null,
    };
  }
  const phase = state.update.phase;
  const canUseButton = state.launchMode !== "cli" && canRequestUpdate(state);
  const fallback = phase === "unsupported" || phase === "failed" || phase === "up_to_date";
  const showManual = state.launchMode !== "desktop" || !canUseButton || fallback;
  return {
    title,
    message: MESSAGES[state.updateCause ?? "protocol"],
    progress: progressText(state),
    updateButton: canUseButton
      ? { label: "Mettre à jour maintenant", disabled: isUpdateInFlight(state.update) }
      : null,
    confirmation:
      state.update.phase === "busy"
        ? {
            message: agentsText(state.update.runningAgents),
            confirmLabel: "Mettre à jour quand même",
          }
        : null,
    manual: showManual
      ? { ...MANUAL, command: MANUAL_UPDATE_COMMAND, restartCommand: RESTART_COMMAND }
      : null,
  };
}
