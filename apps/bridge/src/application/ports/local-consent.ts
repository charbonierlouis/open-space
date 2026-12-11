import type { TypedCredential } from "../../domain/tools/credential";
import type { LinkPrompt } from "../../domain/tools/link-prompt";

/** Réponse de l'utilisateur à une demande de liaison, donnée sur l'ordinateur. */
export type LinkDecision =
  /** `reason: "timeout"` : aucune réponse dans le délai imparti. */
  | { approved: false; reason?: "timeout" }
  /** `credential` : saisi (masqué) pendant l'accord ; absent = accord sans clé. */
  | {
      approved: true;
      credential?: TypedCredential;
      /** Geste explicite : supprimer la clé déjà rangée pour cet outil (sans nouvelle saisie). */
      clearCredential?: true;
    };

/**
 * Consentement LOCAL : la demande s'affiche sur l'ordinateur (terminal du bridge), jamais dans la
 * page web, et seul l'utilisateur devant l'écran peut y répondre. Refus par défaut.
 */
export interface LocalConsent {
  /** Faux sans terminal interactif : aucune demande ne peut être affichée. */
  readonly interactive: boolean;
  /**
   * Affiche la demande et attend la réponse (accord, refus, puis saisie masquée éventuelle). `signal`
   * l'interrompt (arrêt du bridge) : la réponse est alors un refus. Ne lève pas pour un refus.
   */
  ask(prompt: LinkPrompt, signal: AbortSignal): Promise<LinkDecision>;
}
