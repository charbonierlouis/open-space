import { companyName } from "../domain/company";
import { err, type Result } from "../domain/result";
import type { CompanyApi, CompanyApiFailure, CompanyView } from "./company-api";

/** Renomme l'entreprise de la session : le nom est vérifié ici avant d'appeler l'API (qui reste l'autorité). */
export class RenameMyCompany {
  constructor(private readonly api: CompanyApi) {}

  async execute(rawName: string): Promise<Result<CompanyView, CompanyApiFailure>> {
    const name = companyName(rawName);
    if (!name.ok) {
      const { code, message } = name.error;
      return err({ kind: "rejected", code, message, field: "name" });
    }
    return this.api.rename(name.value);
  }
}
