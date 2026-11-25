import { toActivityEntry, type ActivityDraft } from "../domain/activity";
import type { IdGenerator, OrganisationTransaction } from "./ports";

/**
 * Brique interne (pas un cas d'usage exposé) : ajoute une entrée au journal dans la transaction du
 * changement d'état qu'elle décrit.
 */
export async function recordActivity(
  tx: OrganisationTransaction,
  ids: IdGenerator,
  draft: ActivityDraft,
): Promise<void> {
  await tx.activity.append(toActivityEntry(ids.newId(), draft));
}
