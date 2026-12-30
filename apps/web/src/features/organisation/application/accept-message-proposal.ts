import type { Id } from "@open-space/shared/domain";
import type { Agent } from "../domain/agent";
import {
  acceptMessageProposal,
  acceptRecruitmentProposal,
  type ConversationMessage,
} from "../domain/conversation";
import { traceAcceptedProposal } from "../domain/ceo-decision";
import {
  conflict,
  invalid,
  notFound,
  unknownReference,
  type OrganisationError,
} from "../domain/errors";
import { findRecruitmentProfile } from "../domain/recruitment-catalogue";
import { ok, type Result } from "../domain/result";
import type { Task } from "../domain/task";
import { createRoutineIn } from "./create-routine";
import { createTaskIn } from "./create-task";
import { HireAgent } from "./hire-agent";
import { profileHire } from "./hire-profile";
import type { Clock, IdGenerator, OrganisationUnitOfWork } from "./ports";
import { routineView, type RoutineView } from "./routine-view";

/** « Modifier » avant de créer : ce que l'utilisateur corrige dans la carte de la proposition (tâche seulement). */
export interface ProposalOverrides {
  readonly title?: string;
  readonly description?: string;
  readonly officeId?: Id;
  readonly agentId?: Id | null;
}

/**
 * Résultat d'une acceptation, selon la sorte de la proposition. `task` / `routine` / `agent` : ce qui
 * a été créé ; `null` si supprimé depuis (réponse à une acceptation déjà faite).
 */
export type AcceptedProposal =
  | { readonly message: ConversationMessage; readonly task: Task | null }
  | { readonly message: ConversationMessage; readonly routine: RoutineView | null }
  | { readonly message: ConversationMessage; readonly agent: Agent | null };

/**
 * Cas d'usage : « Créer la tâche », « Créer la routine » ou « Accepter » un recrutement. La création
 * passe par la brique du cas d'usage homonyme (`createTaskIn`, `createRoutineIn`,
 * `HireAgent.executeIn` : mêmes règles, dont place libre, profil unique et nom unique), dans la MÊME transaction que la
 * décision de la proposition, qui garde l'identifiant créé. Idempotent : le message est verrouillé
 * (`getForUpdate`), donc deux clics (ou deux onglets) simultanés ne créent qu'un élément ; le second
 * reçoit celui du premier. Si la création est refusée (agent congédié depuis…), rien n'est écrit et
 * la proposition reste en attente. Une routine est créée telle que proposée (sans fin, rattrapage
 * `run_once`, agent proposé comme responsable) : les corrections ne s'y appliquent pas en v1,
 * ni à un recrutement.
 */
export class AcceptMessageProposal {
  private readonly hireAgent: HireAgent;

  constructor(
    private readonly uow: OrganisationUnitOfWork,
    private readonly ids: IdGenerator,
    private readonly clock: Clock,
  ) {
    this.hireAgent = new HireAgent(uow, ids, clock);
  }

  execute(input: {
    readonly messageId: Id;
    readonly overrides?: ProposalOverrides;
  }): Promise<Result<AcceptedProposal, OrganisationError>> {
    return this.uow.run(async (tx) => {
      const message = await tx.conversationMessages.getForUpdate(input.messageId);
      if (!message?.proposal) return notFound("Proposition introuvable.");
      const { proposal } = message;
      const { decision } = proposal;
      if (decision.status === "declined") {
        return conflict("proposal_decided", "Cette proposition a été refusée.");
      }
      const overrides = input.overrides ?? {};
      const corrected = Object.values(overrides).some((value) => value !== undefined);
      if ("recruitment" in proposal) {
        if (decision.status === "accepted" && "agentId" in decision) {
          return ok({ message, agent: await tx.agents.get(decision.agentId) });
        }
        if (corrected) {
          return invalid("overrides", "Un recrutement proposé ne se modifie pas.");
        }
        const { profileId, officeId } = proposal.recruitment;
        const profile = findRecruitmentProfile(profileId);
        if (!profile) return unknownReference("profileId", "Profil introuvable.");
        const hired = await this.hireAgent.executeIn(tx, profileHire(profile, officeId));
        if (!hired.ok) return hired;
        const accepted = acceptRecruitmentProposal(message, hired.value, this.clock.now());
        if (!accepted.ok) return accepted;
        await tx.conversationMessages.save(accepted.value);
        return ok({ message: accepted.value, agent: hired.value });
      }
      if ("routine" in proposal) {
        if (decision.status === "accepted" && "routineId" in decision) {
          const routine = await tx.routines.get(decision.routineId);
          return ok({
            message,
            routine: routine && (await routineView(tx, routine, this.clock.now())),
          });
        }
        if (corrected) {
          return invalid("overrides", "Une routine proposée ne se modifie pas avant sa création.");
        }
        const { routine: draft } = proposal;
        const created = await createRoutineIn(tx, this.ids, this.clock, {
          title: draft.title,
          description: draft.description ?? "",
          officeId: draft.officeId,
          assignee: { kind: "agent", agentId: draft.agentId },
          schedule: draft.schedule,
          timeZone: draft.timeZone,
          endsAt: null,
          missedPolicy: "run_once",
        });
        if (!created.ok) return created;
        const accepted = acceptMessageProposal(message, created.value.id, this.clock.now());
        if (!accepted.ok) return accepted;
        await tx.conversationMessages.save(accepted.value);
        return ok({
          message: accepted.value,
          routine: await routineView(tx, created.value, this.clock.now()),
        });
      }
      if (decision.status === "accepted" && "taskId" in decision) {
        return ok({ message, task: await tx.tasks.get(decision.taskId) });
      }
      const { task: draft } = proposal;
      const created = await createTaskIn(tx, this.ids, this.clock, {
        title: overrides.title ?? draft.title,
        description: overrides.description ?? draft.description ?? "",
        officeId: overrides.officeId ?? draft.officeId,
        agentId: overrides.agentId === undefined ? draft.agentId : overrides.agentId,
      });
      if (!created.ok) return created;
      const { agentId } = created.value;
      const assignee = agentId ? await tx.agents.get(agentId) : null;
      const task = traceAcceptedProposal(created.value, assignee, draft);
      const accepted = acceptMessageProposal(message, task.id, this.clock.now());
      if (!accepted.ok) return accepted;
      await tx.tasks.save(task);
      await tx.conversationMessages.save(accepted.value);
      return ok({ message: accepted.value, task });
    });
  }
}
