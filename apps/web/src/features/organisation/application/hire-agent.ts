import type { Id } from "@open-space/shared/domain";
import { agentActivity } from "../domain/activity";
import { uniqueAgentName } from "../domain/agent-naming";
import { ensureOfficeAcceptsHires } from "../domain/ceo";
import { hireAgent, type Agent, type AgentDraft } from "../domain/agent";
import { unknownReference, type OrganisationError } from "../domain/errors";
import { ok, type Result } from "../domain/result";
import { ensureSeatAvailable } from "../domain/staffing";
import type { Clock, IdGenerator, OrganisationTransaction, OrganisationUnitOfWork } from "./ports";
import { recordActivity } from "./record-activity";

export type HireAgentInput = AgentDraft & { readonly officeId: Id | null };

/**
 * Cas d'usage : recruter un agent. Le bureau est verrouillé le temps de la transaction : deux
 * recrutements simultanés sur la dernière place ne passent pas tous les deux. Sous ce même verrou,
 * le nom est rendu unique parmi les agents du bureau (« Rose », « Rose (2) »…) : deux recrutements
 * concurrents du même profil ne produisent donc jamais deux noms identiques. L'unicité vaut au
 * recrutement seulement (ni un déplacement ni un renommage ne la vérifient). L'agent renvoyé porte
 * le nom final.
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
    let agent = hired.value;
    if (input.officeId !== null) {
      const office = await tx.offices.getForUpdate(input.officeId);
      if (!office) return unknownReference("officeId", "Bureau introuvable.");
      const open = ensureOfficeAcceptsHires(office);
      if (!open.ok) return open;
      const colleagues = await tx.agents.list({ officeId: office.id });
      const seat = ensureSeatAvailable(office, colleagues.length);
      if (!seat.ok) return seat;
      agent = {
        ...agent,
        name: uniqueAgentName(
          agent.name,
          colleagues.map((colleague) => colleague.name),
        ),
      };
    }
    await tx.agents.save(agent);
    await recordActivity(tx, this.ids, agentActivity("agent.hired", agent, now));
    return ok(agent);
  }
}
