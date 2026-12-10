import type { Routine } from "../domain/routine";

/** Combien de titres l'avertissement cite avant d'abréger. */
const MAX_TITLES = 3;

/**
 * L'avertissement des fenêtres « Renvoyer » et « Fermer le bureau » : les routines qui seront
 * supprimées avec eux ; `null` s'il n'y en a pas.
 */
export function removalNotice(routines: readonly Pick<Routine, "title">[]): string | null {
  if (routines.length === 0) return null;
  const [only] = routines;
  if (routines.length === 1 && only) {
    return `Sa routine « ${only.title} » sera supprimée. Les tâches qu'elle a créées restent dans le tableau.`;
  }
  const titles = routines.slice(0, MAX_TITLES).map((routine) => routine.title);
  const more = routines.length - titles.length;
  const list = more > 0 ? `${titles.join(", ")} et ${more} autres` : titles.join(", ");
  return `Ses ${routines.length} routines seront supprimées (${list}). Les tâches qu'elles ont créées restent dans le tableau.`;
}
