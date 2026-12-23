import type {
  OrganisationTransaction,
  OrganisationUnitOfWork,
} from "@/features/organisation/application/ports";

/**
 * Enveloppe une unité de travail pour noter, dans l'ordre, les verrous de ligne posés
 * (`getForUpdate`) : « office:<id> », « agent:<id> », « task:<id> », et le verrou de création de
 * bureau (`lockCreation`) : « creation », celui de répartition (`lockDispatch`) : « dispatch », et celui des outils (`lockChanges`) : « tools », et celui des noms (`lockNames`) : « names ». Sert à prouver l'ordre de verrouillage documenté
 * (création, bureau, agent, tâche).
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
          offices: {
            ...spy(tx.offices, "office"),
            lockCreation: async () => {
              log.push("creation");
              return tx.offices.lockCreation();
            },
          },
          agents: {
            ...spy(tx.agents, "agent"),
            lockNames: async () => {
              log.push("names");
              return tx.agents.lockNames();
            },
          },
          routines: spy(tx.routines, "routine"),
          tools: {
            ...tx.tools,
            lockChanges: async () => {
              log.push("tools");
              return tx.tools.lockChanges();
            },
          },
          tasks: {
            ...spy(tx.tasks, "task"),
            lockDispatch: async () => {
              log.push("dispatch");
              return tx.tasks.lockDispatch();
            },
          },
        } satisfies OrganisationTransaction),
      ),
  };
}
