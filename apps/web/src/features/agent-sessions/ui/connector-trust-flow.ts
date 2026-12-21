/** Résultat de la demande d'accord : réussie, ou une phrase d'erreur déjà lisible. */
export type ConnectorTrustResult =
  { readonly ok: true } | { readonly ok: false; readonly message: string };

/** Le bouton « Toujours autoriser ce connecteur » d'une demande de permission (#298). */
export interface ConnectorTrustOffer {
  /** Nom du connecteur tel que `connector.trust` l'attend. */
  readonly connector: string;
  readonly buttonLabel: string;
  /** Résultat annoncé (`aria-live`) une fois le connecteur autorisé. */
  readonly announcement: string;
  /** Précision lue avec le bouton : ce que cela implique. */
  readonly hint: string;
}

export type ConnectorTrustOutcome =
  /** Connecteur autorisé et demande autorisée. */
  | { readonly status: "done"; readonly announcement: string }
  /** Connecteur autorisé, mais la réponse n'est pas partie : la demande reste. */
  | { readonly status: "not_sent"; readonly announcement: string }
  /** Connecteur autorisé, mais la demande n'attend plus : aucune réponse. */
  | { readonly status: "gone"; readonly announcement: string }
  /** Accord non obtenu (refusé, expiré, échec) : rien n'a changé, la demande reste ouverte. */
  | { readonly status: "failed"; readonly announcement: string };

/**
 * « Toujours autoriser ce connecteur » (#298) : demande l'autorisation automatique (accord sur
 * l'ordinateur) et, SEULEMENT si elle est accordée, répond `allow` à la demande. Sans effet de bord
 * sur la fenêtre : l'appelant la ferme (`done`) ou la laisse (autres cas).
 */
export async function trustConnectorAndAnswer(args: {
  offer: ConnectorTrustOffer;
  trust: (connector: string) => Promise<ConnectorTrustResult>;
  /** Répond `allow` à la demande ; `false` : la réponse n'a pas pu partir. */
  answer: () => boolean;
  /** La demande est-elle toujours en attente ? Relu après l'accord (la file a pu changer). */
  stillPending: () => boolean;
}): Promise<ConnectorTrustOutcome> {
  const { offer, trust, answer, stillPending } = args;
  const trusted = await trust(offer.connector);
  if (!trusted.ok) {
    const reason = /[.!?…]$/.test(trusted.message) ? trusted.message : `${trusted.message}.`;
    return { status: "failed", announcement: `${reason} La demande reste ouverte.` };
  }
  if (!stillPending()) {
    return {
      status: "gone",
      announcement: `${offer.announcement}, mais la demande n'attendait plus.`,
    };
  }
  if (!answer()) {
    return {
      status: "not_sent",
      announcement: `${offer.announcement}, mais la réponse n'a pas pu être envoyée : réessayez d'autoriser la demande.`,
    };
  }
  return { status: "done", announcement: offer.announcement };
}
