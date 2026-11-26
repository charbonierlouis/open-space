import type { Id } from "@open-space/shared/domain";
import type { Agent } from "../domain/agent";
import { agentGoneMessage } from "./agent-sheet-view";

/**
 * Écran affiché dans le tiroir « Mon équipe » : la liste, la fiche d'un agent, ou la confirmation de son
 * renvoi. État d'UI pur (sans React) : la liste garde l'agent quitté pour lui rendre le focus, et le
 * message qui suit un renvoi ou une disparition.
 */
export interface TeamScreenState {
  readonly screen: "list" | "sheet" | "dismiss";
  readonly agentId: Id | null;
  readonly agentName: string | null;
  /** Message de la liste (renvoi réussi, agent disparu) ; effacé à l'ouverture d'une fiche. */
  readonly notice: string | null;
}

export const INITIAL_TEAM_SCREEN: TeamScreenState = {
  screen: "list",
  agentId: null,
  agentName: null,
  notice: null,
};

export type TeamScreenEvent =
  | { readonly type: "open-agent"; readonly agentId: Id; readonly agentName: string }
  | { readonly type: "back" }
  | { readonly type: "ask-dismiss" }
  | { readonly type: "dismissed"; readonly message: string }
  | { readonly type: "vanished"; readonly message: string };

export function teamScreenReducer(state: TeamScreenState, event: TeamScreenEvent): TeamScreenState {
  switch (event.type) {
    case "open-agent":
      return {
        screen: "sheet",
        agentId: event.agentId,
        agentName: event.agentName,
        notice: null,
      };
    case "back":
      // Depuis la confirmation : retour à la fiche ; depuis la fiche : à la liste (l'agent est gardé).
      if (state.screen === "dismiss") return { ...state, screen: "sheet" };
      return state.screen === "sheet" ? { ...state, screen: "list" } : state;
    case "ask-dismiss":
      return state.screen === "sheet" ? { ...state, screen: "dismiss" } : state;
    case "dismissed":
    case "vanished":
      return { ...INITIAL_TEAM_SCREEN, notice: event.message };
  }
}

/**
 * La fiche (ou la confirmation) est ouverte sur un agent qui n'existe plus : un autre onglet l'a renvoyé
 * et la relecture l'a retiré. L'événement ramène à la liste avec un message. Sans effet tant que les
 * données ne sont pas prêtes : pendant un chargement ou une panne, l'absence ne prouve rien.
 */
export function vanishedAgentEvent(
  state: TeamScreenState,
  agents: readonly Pick<Agent, "id">[],
  ready: boolean,
): TeamScreenEvent | null {
  if (!ready || state.screen === "list" || state.agentId === null) return null;
  if (agents.some((agent) => agent.id === state.agentId)) return null;
  return { type: "vanished", message: agentGoneMessage(state.agentName ?? "Cet agent") };
}
