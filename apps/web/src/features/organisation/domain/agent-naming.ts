import { MAX_NAME_LENGTH } from "./entity";

const key = (name: string) => name.normalize("NFC").trim().toLowerCase();

/**
 * Nom d'un agent recruté dans un bureau où `takenNames` sont déjà pris : le nom de base s'il est
 * libre, sinon « Camille (2) », « Camille (3) »… (premier numéro libre). Comparaison sans casse, sans espaces autour
 * et après normalisation Unicode NFC ; la longueur maximale d'un nom est respectée en coupant le nom de base.
 */
export function uniqueAgentName(baseName: string, takenNames: readonly string[]): string {
  const base = baseName.trim();
  const taken = new Set(takenNames.map(key));
  if (!taken.has(key(base))) return base;
  for (let n = 2; ; n += 1) {
    const suffix = ` (${n})`;
    const candidate = `${base.slice(0, MAX_NAME_LENGTH - suffix.length).trimEnd()}${suffix}`;
    if (!taken.has(key(candidate))) return candidate;
  }
}
