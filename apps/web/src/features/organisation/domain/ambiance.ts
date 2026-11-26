import { invalid, type OrganisationError } from "./errors";
import { ok, type Result } from "./result";

/**
 * Ambiance d'un bureau (objet-valeur, liste fermée) : l'habillage de la pièce dans la maquette.
 * Les identifiants sont stockés tels quels en base (contrainte CHECK) ; les libellés d'affichage
 * relèvent de l'UI.
 */
export const AMBIANCES = ["light_wood", "gaming", "garden", "carpet"] as const;
export type Ambiance = (typeof AMBIANCES)[number];

/** Parquet clair : l'ambiance d'un bureau créé sans choix, et celle des bureaux déjà existants. */
export const DEFAULT_AMBIANCE: Ambiance = "light_wood";

export const isAmbiance = (value: string): value is Ambiance =>
  (AMBIANCES as readonly string[]).includes(value);

/** Valide une ambiance reçue (texte libre) ; le message n'écho pas la valeur. */
export function parseAmbiance(raw: string): Result<Ambiance, OrganisationError> {
  if (!isAmbiance(raw)) {
    return invalid("ambiance", `L'ambiance doit être l'une de : ${AMBIANCES.join(", ")}.`);
  }
  return ok(raw);
}
