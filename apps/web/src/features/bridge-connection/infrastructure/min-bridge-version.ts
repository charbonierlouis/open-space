import { MIN_BRIDGE_VERSION, effectiveMinBridgeVersion } from "../domain/bridge-version-policy";

/**
 * Version minimale effective de l'assistant : la plus haute de `MIN_BRIDGE_VERSION` (code) et de
 * `NEXT_PUBLIC_MIN_BRIDGE_VERSION`. L'environnement peut seulement relever le minimum ; une valeur
 * vide ou illisible est ignorée. Littéral `process.env.NEXT_PUBLIC_…` : Next.js le remplace à la
 * compilation.
 */
export function effectiveMinBridgeVersionFromEnv(
  raw: string | undefined = process.env.NEXT_PUBLIC_MIN_BRIDGE_VERSION,
): string {
  return effectiveMinBridgeVersion(MIN_BRIDGE_VERSION, raw ? raw.trim() : null);
}
