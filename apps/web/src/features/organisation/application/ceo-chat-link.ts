import type { CeoChatFailureReason, CeoTaskProposal } from "@open-space/shared/domain";
import type { ChatRequest } from "../domain/ceo-chat";

/**
 * Ce que le CEO signale pendant une discussion : le texte au fil de l'eau, sa proposition de tâche, la
 * fin de la réponse (le texte final fait foi) ou son échec ; ou le lien est perdu. Tout vient de
 * l'émetteur seul : un onglet ne reçoit que la réponse à sa propre demande.
 */
export type CeoChatNotice =
  | {
      readonly type: "delta";
      readonly requestId: string;
      readonly seq: number;
      readonly text: string;
    }
  | { readonly type: "proposal"; readonly requestId: string; readonly proposal: CeoTaskProposal }
  | {
      readonly type: "done";
      readonly requestId: string;
      readonly text: string;
      readonly truncated: boolean;
      readonly proposal: CeoTaskProposal | null;
    }
  | {
      readonly type: "failed";
      readonly requestId: string;
      readonly reason: CeoChatFailureReason;
      readonly message: string;
    }
  | { readonly type: "unlinked" };

/** Port : le lien vers la discussion avec le CEO (le bridge, derrière une couche anti-corruption). */
export interface CeoChatLink {
  subscribe(listener: (notice: CeoChatNotice) => void): () => void;
  /** La requête tient-elle dans la commande du transport ? (sinon le domaine en retire les plus anciens éléments) */
  fits(request: ChatRequest): boolean;
  /** Envoie la demande ; `false` si l'ordinateur n'est pas relié (rien n'est parti). */
  send(request: ChatRequest): boolean;
  /** Demande l'arrêt de la réponse ; `false` si l'ordinateur n'est pas relié. */
  cancel(requestId: string): boolean;
}
