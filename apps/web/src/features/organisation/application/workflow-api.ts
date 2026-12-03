import type { Id } from "@open-space/shared/domain";
import type { Result } from "../domain/result";
import type { Workflow, WorkflowDraft } from "../domain/workflow";
import type { CompanyApiFailure } from "./company-api";

/**
 * Port sortant : `/api/workflows` vu du navigateur (#71). Le `Workflow` du domaine est aussi la forme
 * JSON de l'API ; `origin: "builtin"` marque un workflow par défaut (non modifiable, duplicable).
 */
export interface WorkflowApi {
  /** Les workflows par défaut, puis ceux de l'entreprise. */
  list(): Promise<Result<Workflow[], CompanyApiFailure>>;
  get(id: Id): Promise<Result<Workflow, CompanyApiFailure>>;
  create(draft: WorkflowDraft): Promise<Result<Workflow, CompanyApiFailure>>;
  /** Changements partiels ; un workflow par défaut est refusé (`workflow_builtin`). */
  update(id: Id, changes: Partial<WorkflowDraft>): Promise<Result<Workflow, CompanyApiFailure>>;
  /** Un workflow par défaut est refusé (`workflow_builtin`). */
  remove(id: Id): Promise<Result<void, CompanyApiFailure>>;
  /** Copie personnelle modifiable ; sans nom, « <nom> (copie) ». */
  duplicate(id: Id, name?: string): Promise<Result<Workflow, CompanyApiFailure>>;
}
