import {
  MIN_PROTOCOL_VERSION,
  PROTOCOL_VERSION,
  type OutdatedSide,
} from "@open-space/shared/domain";

/** Plage de versions du protocole parlées par un pair (bornes comprises). */
export interface ProtocolRange {
  readonly min: number;
  readonly max: number;
}

export type Compatibility =
  | { readonly compatible: true; readonly version: number }
  | { readonly compatible: false; readonly outdated: OutdatedSide };

/** Plage parlée par ce build du site. */
export const APP_PROTOCOL_RANGE: ProtocolRange = {
  min: MIN_PROTOCOL_VERSION,
  max: PROTOCOL_VERSION,
};

/**
 * Règle de la poignée de main (docs/architecture.md, « Compatibilité du protocole ») : la version
 * retenue est la plus haute commune, `min(app.max, bridge.max)`, acceptée si elle atteint les deux
 * minimums. Sinon, le côté trop ancien est celui dont la plage est entièrement sous l'autre.
 */
export function checkCompatibility(app: ProtocolRange, bridge: ProtocolRange): Compatibility {
  const version = Math.min(app.max, bridge.max);
  if (version >= Math.max(app.min, bridge.min)) return { compatible: true, version };
  return { compatible: false, outdated: app.max < bridge.min ? "app" : "bridge" };
}

/**
 * Côté trop ancien d'un refus `protocol_mismatch`. Le bridge l'annonce (`outdated`) ; un bridge ≤ v12
 * n'annonce rien : il parle une seule version (`bridgeMax`, sans plage), et le côté se déduit de
 * la plage de ce build.
 */
export function refusalSide(refusal: {
  bridgeMax: number;
  bridgeMin?: number | null;
  outdated?: OutdatedSide | null;
}): OutdatedSide {
  if (refusal.outdated) return refusal.outdated;
  const bridge = { min: refusal.bridgeMin ?? refusal.bridgeMax, max: refusal.bridgeMax };
  const outcome = checkCompatibility(APP_PROTOCOL_RANGE, bridge);
  // Plages en réalité compatibles (refus pour une autre raison) : on ne sait pas, le bridge est
  // supposé en cause (il propose la mise à jour).
  return outcome.compatible ? "bridge" : outcome.outdated;
}
