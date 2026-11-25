import { READ_ONLY_TOOLS } from "@open-space/shared/domain";
import type { AgentDraft } from "../domain/agent";
import type { OrganisationError } from "../domain/errors";
import { ok, type Result } from "../domain/result";
import type { HireAgent } from "./hire-agent";
import type { OpenOffice } from "./open-office";
import type { OrganisationUnitOfWork } from "./ports";

/** Équipe de départ : outils en lecture seule (jamais `Bash`, `Write` ni `Edit` par défaut). */
const STARTER_AGENTS: readonly AgentDraft[] = [
  {
    name: "Ada",
    role: "Développeuse",
    systemPrompt: "Tu es Ada, développeuse. Tu lis le code avant de proposer une modification.",
    allowedTools: [...READ_ONLY_TOOLS],
    toolApproval: "auto_read_only",
    model: "",
    appearance: { color: "#e76f51" },
  },
  {
    name: "Grace",
    role: "Relectrice",
    systemPrompt: "Tu es Grace, relectrice. Tu signales les risques et les incohérences.",
    allowedTools: [...READ_ONLY_TOOLS],
    toolApproval: "ask_always",
    model: "",
    appearance: { color: "#2a9d8f" },
  },
  {
    name: "Linus",
    role: "Architecte",
    systemPrompt: "Tu es Linus, architecte. Tu expliques la structure du projet et ses choix.",
    allowedTools: [...READ_ONLY_TOOLS],
    toolApproval: "auto_read_only",
    model: "",
    appearance: { color: "#264653" },
  },
];

/**
 * Cas d'usage : données de départ (un bureau, trois agents). Sans effet si un bureau existe déjà,
 * donc rejouable. Passe par `OpenOffice` et `HireAgent` : mêmes invariants et même journal que
 * l'API.
 */
export class SeedOrganisation {
  constructor(
    private readonly uow: OrganisationUnitOfWork,
    private readonly openOffice: OpenOffice,
    private readonly hireAgent: HireAgent,
  ) {}

  async execute(): Promise<Result<{ seeded: boolean }, OrganisationError>> {
    const existing = await this.uow.run((tx) => tx.offices.count());
    if (existing > 0) return ok({ seeded: false });
    const office = await this.openOffice.execute({
      name: "Open Space",
      workingDirectory: "open-space",
      seats: 6,
    });
    if (!office.ok) return office;
    for (const agent of STARTER_AGENTS) {
      const hired = await this.hireAgent.execute({ ...agent, officeId: office.value.id });
      if (!hired.ok) return hired;
    }
    return ok({ seeded: true });
  }
}
