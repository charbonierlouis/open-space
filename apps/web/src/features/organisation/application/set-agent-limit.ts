import { agentLimit } from "../domain/agent-limit";
import { err, type Result } from "../domain/result";
import type { CompanyApi, CompanyApiFailure, CompanyView } from "./company-api";

/**
 * Nombre maximal d'agents au travail en même temps (#411). Le serveur vérifie, enregistre et applique
 * la limite à la répartition ; une valeur hors bornes n'est pas envoyée.
 */
export class SetAgentLimit {
  constructor(private readonly api: CompanyApi) {}

  async execute(limit: number): Promise<Result<CompanyView, CompanyApiFailure>> {
    const checked = agentLimit(limit);
    if (!checked.ok) {
      const { code, message } = checked.error;
      return err({ kind: "rejected", code, message, field: "maxConcurrentAgents" });
    }
    return this.api.setAgentLimit(checked.value);
  }
}
