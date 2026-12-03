import type { CeoDecision, CeoFailureReason, Id } from "@open-space/shared/domain";
import type { CeoTeamMember } from "../domain/ceo-team";

/** Tâche soumise au CEO (forme de `ceo.decide.task`). */
export interface CeoTaskBrief {
  readonly id: Id;
  readonly title: string;
  readonly description: string;
}

/** Demande de décision au CEO (forme de `ceo.decide`, sans `type`). */
export interface CeoDecideRequest {
  readonly requestId: string;
  readonly task: CeoTaskBrief;
  readonly team: readonly CeoTeamMember[];
  /** Modèle du CEO ; vide : modèle par défaut du compte. */
  readonly model: string;
}

/** Ce que le CEO signale : il réfléchit, il a décidé, il a échoué, ou le lien est perdu. */
export type CeoNotice =
  | { readonly type: "thinking"; readonly requestId: string; readonly taskId: Id }
  | {
      readonly type: "decided";
      readonly requestId: string;
      readonly taskId: Id;
      readonly decision: CeoDecision;
    }
  | {
      readonly type: "failed";
      readonly requestId: string;
      readonly taskId: Id;
      readonly reason: CeoFailureReason;
      readonly message: string;
    }
  | { readonly type: "unlinked" };

/**
 * Port : le lien vers la décision du CEO (le bridge, derrière une couche anti-corruption). Les
 * notices sont diffusées à tous les onglets : l'écoute filtre par `requestId`.
 */
export interface CeoDecisionLink {
  subscribe(listener: (notice: CeoNotice) => void): () => void;
  /** Envoie la demande ; `false` si l'ordinateur n'est pas relié (rien n'est parti). */
  decide(request: CeoDecideRequest): boolean;
}
