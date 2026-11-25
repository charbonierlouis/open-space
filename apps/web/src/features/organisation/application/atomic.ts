import type { Result } from "../domain/result";
import type { OrganisationTransaction, OrganisationUnitOfWork } from "./ports";

/** Transporte l'erreur métier hors de `uow.run` : lever annule la transaction. */
class Abort<E> extends Error {
  constructor(readonly failure: Result<never, E>) {
    super("Transaction annulée par une erreur métier.");
  }
}

/**
 * Exécute `work` dans UNE transaction, en l'annulant aussi quand il renvoie une erreur métier
 * (`Result` en échec), pas seulement quand il lève : les cas d'usage qui enchaînent plusieurs
 * écritures (seed, mise à jour combinée) sont ainsi « tout ou rien ». L'erreur est renvoyée telle
 * quelle ; une exception remonte inchangée.
 */
export async function runAtomically<T, E>(
  uow: OrganisationUnitOfWork,
  work: (tx: OrganisationTransaction) => Promise<Result<T, E>>,
): Promise<Result<T, E>> {
  try {
    return await uow.run(async (tx) => {
      const result = await work(tx);
      if (!result.ok) throw new Abort<E>(result);
      return result;
    });
  } catch (error) {
    if (error instanceof Abort) return error.failure as Result<never, E>;
    throw error;
  }
}
