/** Version stricte `X.Y.Z` : trois entiers sans zéro initial, ni préfixe, ni suffixe. */
const STRICT_SEMVER = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;

/**
 * Valide la version du bridge (lue dans son `package.json`) : le site la compare à sa version
 * minimale imposée, une version illisible y serait refusée. Lève si elle n'est pas du semver strict.
 */
export function parseBridgeVersion(raw: unknown): string {
  if (typeof raw !== "string" || !STRICT_SEMVER.test(raw)) {
    throw new Error("Version du bridge illisible : attendu X.Y.Z (semver strict).");
  }
  return raw;
}
