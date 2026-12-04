import type {
  AppliedTemplateView,
  CompanyTemplateApi,
  CompanyTemplateView,
} from "../application/company-template-api";
import type { CompanyApiFailure } from "../application/company-api";
import { err, ok, type Result } from "../domain/result";
import type { ToolDraft } from "../domain/tool";

/** Faux en mémoire du port (tests et développement) : modèles fournis, applications retenues. */
export class FakeCompanyTemplateApi implements CompanyTemplateApi {
  readonly applied: Array<{
    templateId: string;
    projects: Record<string, string>;
    tools: ToolDraft[];
  }> = [];

  constructor(
    private readonly templates: readonly CompanyTemplateView[],
    private readonly failure: CompanyApiFailure | null = null,
  ) {}

  async list(): Promise<Result<CompanyTemplateView[], CompanyApiFailure>> {
    return this.failure ? err(this.failure) : ok([...this.templates]);
  }

  async apply(
    templateId: string,
    projects: Readonly<Record<string, string>>,
    tools: readonly ToolDraft[] = [],
  ): Promise<Result<AppliedTemplateView, CompanyApiFailure>> {
    if (this.failure) return err(this.failure);
    this.applied.push({ templateId, projects: { ...projects }, tools: [...tools] });
    const template = this.templates.find((t) => t.id === templateId);
    const offices = template?.offices ?? [];
    return ok({
      offices: offices.length,
      agents: offices.reduce((sum, office) => sum + office.agents.length, 0),
    });
  }
}
