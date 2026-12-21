import type { Id } from "@open-space/shared/domain";
import { agentActivity } from "../domain/activity";
import { uniqueAgentName } from "../domain/agent-naming";
import { hireAgent, type Agent, type AgentHire } from "../domain/agent";
import { ok, type Result } from "../domain/result";
import { conflict, unknownReference, type OrganisationError } from "../domain/errors";
import { ensureProfileNotHired, ensureSeatAvailable } from "../domain/staffing";
import {
  ProfileAlreadyHiredError,
  type Clock,
  type IdGenerator,
  type OrganisationTransaction,
  type OrganisationUnitOfWork,
} from "./ports";
import { recordActivity } from "./record-activity";

export type HireAgentInput = AgentHire & { readonly officeId: Id | null };

/**
 * Cas d'usage : recruter un agent. Le bureau est verrouillé le temps de la transaction : deux
 * recrutements simultanés sur la dernière place ne passent pas tous les deux. Sous ce même verrou,
 * le nom est rendu unique parmi les agents du bureau (« Rose », « Rose (2) »…) : deux recrutements
 * concurrents du même profil ne produisent donc jamais deux noms identiques. L'unicité vaut au
 * recrutement seulement (ni un déplacement ni un renommage ne la vérifient). L'agent renvoyé porte
 * le nom final.
 *
 * Un profil (`profileId`) ne s'embauche qu'une fois par entreprise (#299) : refus `profile_already_hired`
 * si un agent vient déjà de ce profil, quel que soit son bureau. Deux embauches simultanées dans deux
 * bureaux (deux verrous différents) ne se voient pas : l'index unique de la base les départage et
 * son erreur est traduite en ce même refus.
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
    const { officeId, ...hire } = input;
    const office = officeId === null ? null : await tx.offices.getForUpdate(officeId);
    if (officeId !== null && !office) return unknownReference("officeId", "Bureau introuvable.");
    const hired = hireAgent({ id: this.ids.newId(), now }, hire, office);
    if (!hired.ok) return hired;
    const profileId = hired.value.profileId;
    if (profileId !== null) {
      const free = ensureProfileNotHired(profileId, await tx.agents.list());
      if (!free.ok) return free;
    }
    let agent = hired.value;
    if (office) {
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
    try {
      await tx.agents.save(agent);
    } catch (error) {
      if (error instanceof ProfileAlreadyHiredError) {
        return conflict("profile_already_hired", error.message);
      }
      throw error;
    }
    await recordActivity(tx, this.ids, agentActivity("agent.hired", agent, now));
    return ok(agent);
  }
}
