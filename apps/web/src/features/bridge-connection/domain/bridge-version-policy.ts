/**
 * Version minimale de l'assistant (bridge) que le site accepte, même si le protocole est
 * compatible : sert à retirer une version qui a une faille de sécurité. On la relève ici (ou par
 * `NEXT_PUBLIC_MIN_BRIDGE_VERSION`) puis on déploie le site.
 */
export const MIN_BRIDGE_VERSION = "0.0.0";

export type Semver = readonly [number, number, number];

const SEMVER = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;

/** Lit `X.Y.Z` strictement (ni préfixe `v`, ni préversion, ni zéro de tête) ; `null` sinon. */
export function parseSemver(value: string): Semver | null {
  const match = SEMVER.exec(value);
  if (!match) return null;
  const parts = [Number(match[1]), Number(match[2]), Number(match[3])] as const;
  return parts.every(Number.isSafeInteger) ? parts : null;
}

function compare(a: Semver, b: Semver): number {
  for (let i = 0; i < 3; i++) {
    if (a[i]! !== b[i]!) return a[i]! - b[i]!;
  }
  return 0;
}

/** Une version illisible est refusée : on ne sait pas si elle est sûre. */
export function isBridgeVersionAllowed(version: string, minimum: string): boolean {
  const parsed = parseSemver(version);
  const min = parseSemver(minimum);
  if (!parsed) return false;
  return !min || compare(parsed, min) >= 0;
}

/**
 * Minimum effectif : le plus haut du code et de l'environnement. L'environnement peut seulement
 * relever le minimum ; une valeur illisible est ignorée.
 */
export function effectiveMinBridgeVersion(codeMin: string, envMin: string | null): string {
  const env = envMin === null ? null : parseSemver(envMin);
  const code = parseSemver(codeMin);
  if (!env) return codeMin;
  if (!code) return envMin as string;
  return compare(env, code) > 0 ? (envMin as string) : codeMin;
}
