import { invalid, type OrganisationError } from "./errors";
import { ok, type Result } from "./result";

// Nombre maximal d'agents au travail en même temps dans une entreprise (#396). À ne pas confondre avec
// la capacité de l'ordinateur relié (`DEFAULT_MAX_CONCURRENT_AGENTS` du shared kernel), annoncée par
// le bridge : les deux ont leur propre défaut.
export const MIN_AGENT_LIMIT = 1;
export const MAX_AGENT_LIMIT = 10;
export const DEFAULT_AGENT_LIMIT = 3;

/** Limite valide : un entier de 1 à 10. */
export function agentLimit(value: number): Result<number, OrganisationError> {
  if (!Number.isInteger(value) || value < MIN_AGENT_LIMIT || value > MAX_AGENT_LIMIT) {
    return invalid(
      "maxConcurrentAgents",
      `Choisissez un nombre entier de ${MIN_AGENT_LIMIT} à ${MAX_AGENT_LIMIT}.`,
    );
  }
  return ok(value);
}

/** Places offertes à la répartition : la plus petite de la limite et de la capacité annoncée. */
export const dispatchCapacity = (limit: number, announced: number): number =>
  Math.min(limit, announced);
