import type {
  OrganisationTransaction,
  OrganisationUnitOfWork,
} from "@/features/organisation/application/ports";

/**
 * Enveloppe une unité de travail pour noter, dans l'ordre, les verrous de ligne posés
 * (`getForUpdate`) : « office:<id> », « agent:<id> », « task:<id> ». Sert à prouver l'ordre de
 * verrouillage documenté (bureau, agent, tâche).
 */
export function recordLocks(uow: OrganisationUnitOfWork, log: string[]): OrganisationUnitOfWork {
  const spy = <T extends { getForUpdate(id: string): Promise<unknown> }>(
    repository: T,
    table: string,
  ): T => ({
    ...repository,
    getForUpdate: async (id: string) => {
      log.push(`${table}:${id}`);
      return repository.getForUpdate(id);
    },
  });
  return {
    run: (work) =>
      uow.run((tx) =>
        work({
          ...tx,
          offices: spy(tx.offices, "office"),
          agents: spy(tx.agents, "agent"),
          tasks: spy(tx.tasks, "task"),
        } satisfies OrganisationTransaction),
      ),
  };
}
