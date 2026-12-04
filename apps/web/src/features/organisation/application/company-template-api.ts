import type { CompanyApiFailure } from "./company-api";
import type { Result } from "../domain/result";
import type { ToolDraft } from "../domain/tool";

export interface TemplateAgentView {
  readonly profileId: string;
  readonly name: string;
  readonly role: string;
  readonly color: string;
}

export interface TemplateOfficeView {
  /** Clé du bureau dans le modèle : associe un projet au bureau lors de la création. */
  readonly key: string;
  readonly name: string;
  readonly ambiance: string;
  readonly agents: readonly TemplateAgentView[];
}

/** Modèle d'entreprise tel que le navigateur le connaît (#85) ; « Entreprise vide » n'en fait pas partie. */
export interface CompanyTemplateView {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly icon: string;
  readonly offices: readonly TemplateOfficeView[];
}

export interface AppliedTemplateView {
  readonly offices: number;
  readonly agents: number;
}

/** Port sortant : `GET /api/company-templates` et `POST /api/company/template` vus du navigateur. */
export interface CompanyTemplateApi {
  list(): Promise<Result<CompanyTemplateView[], CompanyApiFailure>>;
  /**
   * Crée les bureaux et agents du modèle ; `projects` : un projet par clé de bureau ; `tools` : les
   * outils choisis à l'étape « Outils » (#118), ajoutés à l'entreprise dans la même transaction.
   */
  apply(
    templateId: string,
    projects: Readonly<Record<string, string>>,
    tools?: readonly ToolDraft[],
  ): Promise<Result<AppliedTemplateView, CompanyApiFailure>>;
}
