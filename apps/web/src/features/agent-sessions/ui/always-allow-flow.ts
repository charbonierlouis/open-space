import type { AlwaysAllowOffer } from "./always-allow-view";

/** Réponse de l'enregistrement du droit : succès, ou une phrase d'erreur déjà lisible. */
export type AlwaysAllowResult =
  { readonly ok: true } | { readonly ok: false; readonly message: string };

export type AlwaysAllowOutcome =
  /** Droit enregistré et demande autorisée. */
  | { readonly status: "done"; readonly announcement: string }
  /** Droit enregistré, mais la réponse n'est pas partie (ordinateur injoignable) : la demande reste. */
  | { readonly status: "not_sent"; readonly announcement: string }
  /** Droit non enregistré : rien n'a changé, la demande reste ouverte. */
  | { readonly status: "failed"; readonly announcement: string };

/**
 * « Toujours autoriser » (#207) : enregistre le droit de l'agent, et seulement si c'est fait répond
 * `allow` à la demande. Le résultat est une phrase à annoncer (`aria-live`). Sans effet de bord
 * sur la fenêtre : l'appelant décide de la fermer (`done`) ou de la laisser (autres cas).
 */
export async function alwaysAllowAndAnswer(args: {
  offer: AlwaysAllowOffer;
  agentId: string;
  tool: string;
  alwaysAllow: (agentId: string, tool: string) => Promise<AlwaysAllowResult>;
  /** Répond `allow` à la demande ; `false` : la réponse n'a pas pu partir. */
  answer: () => boolean;
}): Promise<AlwaysAllowOutcome> {
  const { offer, agentId, tool, alwaysAllow, answer } = args;
  const saved = await alwaysAllow(agentId, tool);
  if (!saved.ok) {
    const reason = /[.!?…]$/.test(saved.message) ? saved.message : `${saved.message}.`;
    return {
      status: "failed",
      announcement: `« Toujours autoriser » n'a pas été enregistré : ${reason} La demande reste ouverte.`,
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
