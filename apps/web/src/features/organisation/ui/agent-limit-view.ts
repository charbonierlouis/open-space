import type { CompanyApiFailure } from "../application/company-api";
import { MAX_AGENT_LIMIT, MIN_AGENT_LIMIT } from "../domain/agent-limit";
import type { Result } from "../domain/result";

/** Textes du réglage « Agents au travail en même temps » de la fenêtre Réglages (#411). */
export const AGENT_LIMIT_TEXT = {
  section: "Entreprise",
  label: "Agents au travail en même temps",
  help: `Plus il y a d'agents en même temps, plus votre quota Claude se consomme vite et plus votre ordinateur est sollicité. De ${MIN_AGENT_LIMIT} à ${MAX_AGENT_LIMIT}.`,
  saving: "Enregistrement…",
};

export const AGENT_LIMIT_OPTIONS: readonly number[] = Array.from(
  { length: MAX_AGENT_LIMIT - MIN_AGENT_LIMIT + 1 },
  (_, index) => MIN_AGENT_LIMIT + index,
);

export const agentLimitSavedMessage = (limit: number): string =>
  limit === 1
    ? "Enregistré : 1 agent au travail à la fois."
    : `Enregistré : ${limit} agents au travail en même temps.`;

/** L'ordinateur relié accepte moins d'agents que le réglage (#412) ; `null` sinon, ou sans ordinateur. */
export const computerLimitMessage = (limit: number, capacity: number | null): string | null =>
  capacity === null || capacity >= limit
    ? null
    : `Cet ordinateur limite à ${capacity} ${capacity === 1 ? "agent" : "agents"} en même temps, même si vous choisissez plus.`;

/** Message d'échec ; `kept` est la valeur toujours enregistrée, de nouveau affichée. */
export function describeAgentLimitFailure(failure: CompanyApiFailure, kept: number): string {
  const back = `Le réglage reste à ${kept}.`;
  switch (failure.kind) {
    case "rejected":
      return `${failure.message} ${back}`;
    case "unauthenticated":
      return `Votre session a expiré : reconnectez-vous. ${back}`;
    case "unavailable":
      return `Le changement n'a pas pu être enregistré : réessayez. ${back}`;
  }
}

type Outcome = Result<unknown, CompanyApiFailure>;

/**
 * Enregistre un choix à la fois. Une valeur choisie pendant un envoi (flèches du clavier) part à sa
 * suite, seule la dernière compte : deux réponses croisées ne peuvent pas enregistrer l'ancienne.
 * `settled` n'est appelé que pour la dernière valeur.
 */
export function createLatestSaver() {
  let wanted: number | null = null;
  let running = false;
  return async (
    value: number,
    send: (value: number) => Promise<Outcome>,
    settled: (value: number, outcome: Outcome) => void,
  ): Promise<void> => {
    wanted = value;
    if (running) return;
    running = true;
    try {
      while (wanted !== null) {
        const current: number = wanted;
        wanted = null;
        const outcome = await send(current);
        if (wanted === null) settled(current, outcome);
      }
    } finally {
      running = false;
    }
  };
}
