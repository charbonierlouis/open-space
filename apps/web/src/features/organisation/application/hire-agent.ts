import type { Id } from "@open-space/shared/domain";
import { agentActivity } from "../domain/activity";
import { hireAgent, type Agent, type AgentDraft } from "../domain/agent";
import { unknownReference, type OrganisationError } from "../domain/errors";
import type { Result } from "../domain/result";
import { ensureSeatAvailable } from "../domain/staffing";
import type { Clock, IdGenerator, OrganisationTransaction, OrganisationUnitOfWork } from "./ports";
import { recordActivity } from "./record-activity";

export type HireAgentInput = AgentDraft & { readonly officeId: Id | null };

/**
 * Cas d'usage : recruter un agent. Le bureau est verrouillé le temps de la transaction : deux
 * recrutements simultanés sur la dernière place ne passent pas tous les deux.
 */
export class HireAgent {
  constructor(
    private readonly uow: OrganisationUnitOfWork,
    private readonly ids: IdGenerator,
    private readonly clock: Clock,
  ) {}

  execute(input: HireAgentInput): Promise<Result<Agent, OrganisationError>> {
    return this.uow.run((tx) => this.executeIn(tx, input));
  }

  /** Dans la transaction d'un appelant (cas d'usage composé, ex. le seed). */
  async executeIn(
    tx: OrganisationTransaction,
    input: HireAgentInput,
  ): Promise<Result<Agent, OrganisationError>> {
    const now = this.clock.now();
    const hired = hireAgent({ id: this.ids.newId(), now }, input);
    if (!hired.ok) return hired;
    if (input.officeId !== null) {
      const office = await tx.offices.getForUpdate(input.officeId);
      if (!office) return unknownReference("officeId", "Bureau introuvable.");
      const seat = ensureSeatAvailable(office, await tx.agents.countByOffice(office.id));
      if (!seat.ok) return seat;
    }
    await tx.agents.save(hired.value);
    await recordActivity(tx, this.ids, agentActivity("agent.hired", hired.value, now));
    return hired;
  }
}
