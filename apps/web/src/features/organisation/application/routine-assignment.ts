import type { Id } from "@open-space/shared/domain";
import { isCeoAgent } from "../domain/ceo";
import { findDefaultWorkflow } from "../domain/default-workflows";
import { conflict, invalid, unknownReference, type OrganisationError } from "../domain/errors";
import { ok, type Result } from "../domain/result";
import type { RoutineAssignee } from "../domain/routine";
import { stepsToRepair, workflowAgentChecker, workflowGroupChecker } from "../domain/workflow";
import type { OrganisationTransaction } from "./ports";

/**
 * Vérifie à qui une routine est confiée et en déduit son bureau : celui de l'agent, celui du CEO ;
 * pour un workflow, le bureau choisi (obligatoire : la tâche y naît avant que le workflow ne la
 * confie aux agents de ses étapes). Un workflow « à réparer » (étape sans agent, ou agent renvoyé) est
 * refusé : il ne se lancerait à aucune échéance. `officeId` explicite : doit être celui de l'agent.
 */
export async function resolveRoutineOffice(
  tx: OrganisationTransaction,
  assignee: RoutineAssignee,
  officeId: Id | undefined,
): Promise<Result<Id, OrganisationError>> {
  switch (assignee.kind) {
    case "agent": {
      const agent = await tx.agents.get(assignee.agentId);
      if (!agent) return unknownReference("assignee", "Agent introuvable.");
      if (isCeoAgent(agent)) {
        return invalid("assignee", "Pour confier une routine au CEO, choisissez « le CEO ».");
      }
      if (agent.officeId === null) return invalid("assignee", "Cet agent n'a pas de bureau.");
      if (officeId !== undefined && officeId !== agent.officeId) {
        return conflict("agent_not_in_office", "L'agent n'appartient pas à ce bureau.");
      }
      return ok(agent.officeId);
    }
    case "ceo": {
      const ceo = (await tx.agents.list()).find(isCeoAgent);
      if (!ceo || ceo.officeId === null) {
        return unknownReference("assignee", "Le CEO est introuvable.");
      }
      return ok(ceo.officeId);
    }
    case "workflow": {
      if (officeId === undefined) {
        return invalid("officeId", "Choisissez le bureau où créer les tâches du workflow.");
      }
      if (!(await tx.offices.get(officeId))) {
        return unknownReference("officeId", "Bureau introuvable.");
      }
      const workflow =
        findDefaultWorkflow(assignee.workflowId) ?? (await tx.workflows.get(assignee.workflowId));
      if (!workflow) return unknownReference("assignee", "Workflow introuvable.");
      const [broken] = stepsToRepair(
        workflow,
        workflowAgentChecker(await tx.agents.list()),
        workflowGroupChecker(await tx.agentGroups.list()),
      );
      if (broken !== undefined) {
        return invalid(
          "assignee",
          `Ce workflow est à réparer : choisissez à qui confier l'étape ${broken + 1} « ${workflow.steps[broken]?.title} ».`,
        );
      }
      return ok(officeId);
    }
  }
}
