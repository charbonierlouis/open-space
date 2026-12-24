import type {
  CompanyAccess,
  CompanyApi,
  CompanyApiFailure,
  CompanyView,
} from "../features/organisation/application/company-api";
import { err, ok, type Result } from "../features/organisation/domain/result";

/** Double du port `CompanyApi` : réponses choisies à la main, appels enregistrés dans l'ordre. */
export class FakeCompanyApi implements CompanyApi {
  readonly calls: string[] = [];
  access: Result<CompanyAccess, CompanyApiFailure> = ok({
    company: {
      id: "company-1",
      name: "Mon entreprise",
      claimedLegacy: false,
      ceoAutoAssign: false,
      maxConcurrentAgents: 3,
    },
    outcome: "existing",
  });
  renameResult: Result<CompanyView, CompanyApiFailure> | null = null;

  async current(): Promise<Result<CompanyAccess, CompanyApiFailure>> {
    this.calls.push("current");
    return this.access;
  }

  async setCeoAutoAssign(enabled: boolean): Promise<Result<CompanyView, CompanyApiFailure>> {
    this.calls.push(`ceoAutoAssign:${enabled}`);
    if (this.renameResult) return this.renameResult;
    return this.access.ok
      ? ok({ ...this.access.value.company, ceoAutoAssign: enabled })
      : err(this.access.error);
  }

  async setAgentLimit(limit: number): Promise<Result<CompanyView, CompanyApiFailure>> {
    this.calls.push(`agentLimit:${limit}`);
    if (this.renameResult) return this.renameResult;
    return this.access.ok
      ? ok({ ...this.access.value.company, maxConcurrentAgents: limit })
      : err(this.access.error);
  }

  async rename(name: string): Promise<Result<CompanyView, CompanyApiFailure>> {
    this.calls.push(`rename:${name}`);
    if (this.renameResult) return this.renameResult;
    return this.access.ok ? ok({ ...this.access.value.company, name }) : err(this.access.error);
  }
}
