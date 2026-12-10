import type { Id } from "@open-space/shared/domain";
import type { OrganisationTransaction } from "./ports";

/**
 * Supprime UNE routine que l'appelant a déjà verrouillée (`routines.getForUpdate`) : ses tâches sont
 * détachées (elles survivent), puis elle est supprimée avec ses échéances sautées.
 */
export async function removeLockedRoutine(tx: OrganisationTransaction, id: Id): Promise<void> {
  await tx.tasks.detachRoutine(id);
  await tx.routines.delete(id);
}

/**
 * Supprime des routines sous verrou : chacune est relue `FOR UPDATE` (une matérialisation
 * concurrente a pu la modifier ou la supprimer), ses tâches sont détachées (elles survivent), puis
 * elle est supprimée avec ses échéances sautées. L'appelant a déjà pris le verrou de répartition :
 * ordre « répartition, routine, tâches », comme la matérialisation. Renvoie le nombre supprimé.
 */
export async function removeRoutines(
  tx: OrganisationTransaction,
  routineIds: readonly Id[],
): Promise<number> {
  let removed = 0;
  for (const id of routineIds) {
    if (!(await tx.routines.getForUpdate(id))) continue;
    await removeLockedRoutine(tx, id);
    removed += 1;
  }
  return removed;
}
