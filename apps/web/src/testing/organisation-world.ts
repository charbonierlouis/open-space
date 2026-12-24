import type { Agent } from "@/features/organisation/domain/agent";
import type { AgentGroup } from "@/features/organisation/domain/agent-group";
import type { Office } from "@/features/organisation/domain/office";
import type { Routine } from "@/features/organisation/domain/routine";
import type { Task } from "@/features/organisation/domain/task";
import type { ToolRef } from "@/features/organisation/domain/tool";
import type { Workflow } from "@/features/organisation/domain/workflow";
import type { WorkflowRun } from "@/features/organisation/domain/workflow-run";
import { FakeClock } from "./fake-clock";
import { InMemoryOrganisationUnitOfWork } from "./in-memory-organisation";
import { SequentialIdGenerator } from "./sequential-id-generator";

/** Monde de test des cas d'usage Organisation : faux ports en mémoire et semis d'entités. */
export function createOrganisationWorld() {
  const uow = new InMemoryOrganisationUnitOfWork();
  const ids = new SequentialIdGenerator("id");
  const clock = new FakeClock(1_000);
  return {
    uow,
    ids,
    clock,
    /** Arguments communs des cas d'usage qui écrivent : `new HireAgent(...world.deps)`. */
    deps: [uow, ids, clock] as const,
    /** Enregistre directement des entités (hors cas d'usage), dans l'ordre des dépendances. */
    async put(entities: {
      offices?: Office[];
      agents?: Agent[];
      groups?: AgentGroup[];
      tasks?: Task[];
      routines?: Routine[];
      tools?: ToolRef[];
      workflows?: Workflow[];
      workflowRuns?: WorkflowRun[];
    }): Promise<void> {
      await uow.run(async (tx) => {
        for (const tool of entities.tools ?? []) await tx.tools.save(tool);
        for (const office of entities.offices ?? []) await tx.offices.save(office);
        for (const agent of entities.agents ?? []) await tx.agents.save(agent);
        for (const group of entities.groups ?? []) await tx.agentGroups.save(group);
        for (const routine of entities.routines ?? []) await tx.routines.save(routine);
        for (const workflow of entities.workflows ?? []) await tx.workflows.save(workflow);
        for (const task of entities.tasks ?? []) await tx.tasks.save(task);
        for (const run of entities.workflowRuns ?? []) await tx.workflowRuns.save(run);
      });
    },
  };
}

export type OrganisationWorld = ReturnType<typeof createOrganisationWorld>;
