// Accord local dans la coque (#156) : la demande du bridge s'affiche sur l'ordinateur, jamais dans la
// page web. Ces types sont PROPRES À LA COQUE : ils reprennent la forme de `LinkPrompt` et de
// `LinkDecision` du bridge sans en dépendre (la couche application n'importe pas le bridge).

/** Ce que l'utilisateur doit saisir en plus de son accord. */
export type ConsentCollects = "none" | "environment" | "access_key" | "oauth_client";

/** Demande déjà préparée (texte neutralisé) par le domaine du bridge. */
export interface ConsentPrompt {
  title: string;
  lines: string[];
  warnings: string[];
  collects: ConsentCollects;
  /** Question à poser ; absente : « Relier cet outil ? ». */
  question?: string;
  /** Une clé est déjà rangée : une saisie vide la garde. */
  storedCredential?: boolean;
}

/** Identifiant saisi (masqué) pendant l'accord : secret, jamais journalisé. */
export type ConsentCredential =
  | { kind: "headers"; headers: Record<string, string> }
  | { kind: "env"; env: Record<string, string> };

/** Client OAuth préenregistré (#286) : identifiant en clair, secret facultatif (jamais journalisé). */
export interface ConsentOAuthClient {
  clientId: string;
  clientSecret?: string;
}

/** Réponse de l'utilisateur ; le refus est la réponse par défaut. */
export type ConsentAnswer =
  | { approved: false }
  | {
      approved: true;
      credential?: ConsentCredential;
      clearCredential?: true;
      oauthClient?: ConsentOAuthClient;
    };

/**
 * Affichage de la demande sur l'ordinateur (boîte native ou petite fenêtre dédiée) : attend la
 * réponse de l'utilisateur. `signal` l'interrompt (demande expirée ou annulée, bridge arrêté) :
 * l'affichage se ferme et la réponse est un refus. Ne lève pas pour un refus.
 */
export interface ConsentPresenter {
  present(prompt: ConsentPrompt, signal: AbortSignal): Promise<ConsentAnswer>;
}
