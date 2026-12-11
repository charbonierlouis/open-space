import { READ_ONLY_TOOLS } from "@open-space/shared/domain";
import type { AgentDraft } from "../domain/agent";
import { isCeoOffice } from "../domain/ceo";
import type { OrganisationError } from "../domain/errors";
import { ok, type Result } from "../domain/result";
import { runAtomically } from "./atomic";
import type { HireAgent } from "./hire-agent";
import type { OpenOffice } from "./open-office";
import type { OrganisationUnitOfWork } from "./ports";

/**
 * Équipe de départ : lecture seule vraie (#69), jamais `Bash`, `Write` ni `Edit` : aucun outil à
 * demander, tout le reste est interdit.
 */
const STARTER_AGENTS: readonly AgentDraft[] = [
  {
    name: "Ada",
    role: "Développeuse",
    systemPrompt: "Tu es Ada, développeuse. Tu lis le code avant de proposer une modification.",
    allowedTools: [...READ_ONLY_TOOLS],
    requestableTools: [],
    toolApproval: "auto_read_only",
    model: "",
    appearance: { color: "#e76f51" },
  },
  {
    name: "Grace",
    role: "Relectrice",
    systemPrompt: "Tu es Grace, relectrice. Tu signales les risques et les incohérences.",
    allowedTools: [...READ_ONLY_TOOLS],
    requestableTools: [],
    toolApproval: "ask_always",
    model: "",
    appearance: { color: "#2a9d8f" },
  },
  {
    name: "Linus",
    role: "Architecte",
    systemPrompt: "Tu es Linus, architecte. Tu expliques la structure du projet et ses choix.",
    allowedTools: [...READ_ONLY_TOOLS],
    requestableTools: [],
    toolApproval: "auto_read_only",
    model: "",
    appearance: { color: "#264653" },
  },
];

/**
 * Cas d'usage : données de départ (un bureau, trois agents). Sans effet si un bureau existe déjà,
 * donc rejouable. Passe par `OpenOffice` et `HireAgent` : mêmes invariants et même journal que
 * l'API.
 *
 * Tout tient dans UNE unité de travail : vérification d'existence, bureau et recrutements sont
 * validés ensemble ou pas du tout (jamais de seed partiel). Le verrou de création de bureau est
 * pris d'abord : deux seeds concurrents se sérialisent, le second voit le bureau du premier.
 */
export class SeedOrganisation {
  constructor(
    private readonly uow: OrganisationUnitOfWork,
    private readonly openOffice: OpenOffice,
    private readonly hireAgent: HireAgent,
  ) {}

  execute(): Promise<Result<{ seeded: boolean }, OrganisationError>> {
    return runAtomically<{ seeded: boolean }, OrganisationError>(this.uow, async (tx) => {
      await tx.offices.lockCreation();
      // Le bureau du CEO existe dans toute entreprise : seuls les bureaux standards comptent.
      const offices = await tx.offices.list();
      if (offices.some((office) => !isCeoOffice(office))) return ok({ seeded: false });
      const office = await this.openOffice.executeIn(tx, {
        name: "Open Space",
        workingDirectory: "open-space",
        seats: 6,
      });
      if (!office.ok) return office;
      for (const agent of STARTER_AGENTS) {
        const hired = await this.hireAgent.executeIn(tx, { ...agent, officeId: office.value.id });
        if (!hired.ok) return hired;
      }
      return ok({ seeded: true });
    });
  }
}
