import type { Result } from "../domain/result";
import type { CompanyApi, CompanyApiFailure, CompanyView } from "./company-api";

/**
 * Règle « Laisser le CEO confier directement » (#88) : accepter sans confirmation la proposition du
 * CEO. Le serveur ne fait que stocker le réglage ; il valide quand même chaque décision.
 */
export class SetCeoAutoAssign {
  constructor(private readonly api: CompanyApi) {}

  execute(enabled: boolean): Promise<Result<CompanyView, CompanyApiFailure>> {
    return this.api.setCeoAutoAssign(enabled);
  }
}
