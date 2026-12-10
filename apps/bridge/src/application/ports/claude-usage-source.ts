import type { LimitReading } from "../../domain/usage/claude-usage";

/** Ce que la source a appris : des limites observées, ou l'absence de limite d'abonnement. */
export type UsageReading = { kind: "readings"; readings: LimitReading[] } | { kind: "unavailable" };

/**
 * Source de l'utilisation de Claude hors d'une tâche (API `/usage` du SDK, expérimentale) : lit sans
 * lancer de tour de modèle, donc sans consommer. Rejette quand elle n'a rien appris (échec,
 * délai dépassé, non connecté) : le cas d'usage le traite comme « rien appris ».
 */
export interface ClaudeUsageSource {
  /** `signal` : arrêt du bridge, la lecture s'interrompt et la CLI se ferme. */
  read(signal?: AbortSignal): Promise<UsageReading>;
}
