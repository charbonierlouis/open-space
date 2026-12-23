import type { Agent } from "./agent";
import { CEO_NAME } from "./ceo";
import { conflict, type OrganisationError } from "./errors";
import { RECRUITMENT_CATALOGUE } from "./recruitment-catalogue";
import { ok, type Result } from "./result";

// Nom d'une copie d'agent (#444). La règle « pris » est plus stricte que celle de l'embauche
// (`uniqueAgentName`, inchangée) : elle ignore aussi les accents (« ines » = « Inès »).

/** Clé de comparaison : sans casse, sans accents (NFD sans diacritiques) ni espaces autour. */
export const agentNameKey = (name: string): string =>
  name
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .trim()
    .toLowerCase();

export const isAgentNameTaken = (name: string, reserved: readonly string[]): boolean => {
  const key = agentNameKey(name);
  return reserved.some((taken) => agentNameKey(taken) === key);
};

/**
 * Noms réservés d'une entreprise : ses agents (tous bureaux, sans bureau et CEO compris), le
 * catalogue intégré et les profils donnés (personnalisés, ou le catalogue fusionné).
 */
export const reservedAgentNames = (
  agents: readonly Pick<Agent, "name">[],
  profiles: readonly { readonly draft: { readonly name: string } }[],
): string[] => [
  CEO_NAME,
  ...agents.map((agent) => agent.name),
  ...RECRUITMENT_CATALOGUE.map((profile) => profile.draft.name),
  ...profiles.map((profile) => profile.draft.name),
];

export function ensureNameAvailable(
  name: string,
  reserved: readonly string[],
): Result<void, OrganisationError> {
  return isAgentNameTaken(name, reserved)
    ? conflict("agent_name_taken", "Ce nom est déjà pris.")
    : ok(undefined);
}

/** Prénoms proposés à une copie : aucun n'est porté par le catalogue intégré. */
export const AGENT_FIRST_NAMES: readonly string[] = [
  "Adèle",
  "Aïcha",
  "Alban",
  "Alice",
  "Amaury",
  "Amine",
  "Anaïs",
  "Aurélien",
  "Baptiste",
  "Béatrice",
  "Bilal",
  "Capucine",
  "Cédric",
  "Céleste",
  "Clément",
  "Constance",
  "Damien",
  "Éléonore",
  "Élise",
  "Émile",
  "Fanny",
  "Farid",
  "Félix",
  "Flora",
  "Gaspard",
  "Gaël",
  "Hélène",
  "Ibrahim",
  "Iris",
  "Ismaël",
  "Joachim",
  "Joséphine",
  "Judith",
  "Kenza",
  "Léa",
  "Léon",
  "Liam",
  "Louise",
  "Manon",
  "Marius",
  "Mathilde",
  "Mehdi",
  "Mila",
  "Nina",
  "Nolan",
  "Océane",
  "Olga",
  "Oscar",
  "Paloma",
  "Pierre",
  "Romane",
  "Salomé",
  "Samir",
  "Simon",
  "Solène",
  "Tess",
  "Théo",
  "Valentin",
  "Yasmine",
  "Zélie",
];

/**
 * Prénom libre pour une copie, choisi par `random` (dans [0, 1[, injecté par l'appelant) ; `null`
 * quand la liste est épuisée.
 */
export function proposeAgentName(reserved: readonly string[], random: () => number): string | null {
  const taken = new Set(reserved.map(agentNameKey));
  const free = AGENT_FIRST_NAMES.filter((name) => !taken.has(agentNameKey(name)));
  return free[Math.min(free.length - 1, Math.floor(random() * free.length))] ?? null;
}
