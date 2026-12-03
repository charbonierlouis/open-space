import type { Id } from "@open-space/shared/domain";
import type { CompanyApiFailure } from "../application/company-api";
import type { WorkflowApi } from "../application/workflow-api";
import { DEFAULT_WORKFLOWS, findDefaultWorkflow } from "../domain/default-workflows";
import type { OrganisationError } from "../domain/errors";
import { err, ok, type Result } from "../domain/result";
import {
  checkWorkflowName,
  createWorkflow,
  duplicateWorkflow,
  ensureWorkflowDeletable,
  reviseWorkflow,
  workflowAgentChecker,
  type AgentCheck,
  type Workflow,
  type WorkflowDraft,
} from "../domain/workflow";

const rejected = (error: OrganisationError): CompanyApiFailure => ({
  kind: "rejected",
  code: error.code,
  message: error.message,
  ...("field" in error ? { field: error.field } : {}),
});

const NOT_FOUND: OrganisationError = { code: "not_found", message: "Ressource introuvable." };

/**
 * Faux en mémoire du port (tests et développement) : mêmes règles que le serveur (domaine), workflows
 * par défaut compris. Les agents valides sont ceux de `agentIds`.
 */
export class FakeWorkflowApi implements WorkflowApi {
  /** Workflows personnels, dans l'ordre de création. */
  private readonly custom: Workflow[] = [];
  private counter = 0;
  private readonly isAgent: AgentCheck;

  /** `agentIds` : les agents de l'entreprise, qui peuvent tenir une étape. */
  constructor(
    private readonly failure: CompanyApiFailure | null = null,
    agentIds: readonly string[] = ["agent-1", "agent-2"],
  ) {
    this.isAgent = workflowAgentChecker(agentIds.map((id) => ({ id, kind: "hired" as const })));
  }

  private find(id: Id): Workflow | undefined {
    return findDefaultWorkflow(id) ?? this.custom.find((workflow) => workflow.id === id);
  }

  private next() {
    this.counter += 1;
    return { id: `workflow-${this.counter}`, now: this.counter };
  }

  async list(): Promise<Result<Workflow[], CompanyApiFailure>> {
    return this.failure ? err(this.failure) : ok([...DEFAULT_WORKFLOWS, ...this.custom]);
  }

  async get(id: Id): Promise<Result<Workflow, CompanyApiFailure>> {
    if (this.failure) return err(this.failure);
    const found = this.find(id);
    return found ? ok(found) : err(rejected(NOT_FOUND));
  }

  async create(draft: WorkflowDraft): Promise<Result<Workflow, CompanyApiFailure>> {
    if (this.failure) return err(this.failure);
    const created = createWorkflow(this.next(), draft, this.isAgent);
    if (!created.ok) return err(rejected(created.error));
    this.custom.push(created.value);
    return ok(created.value);
  }

  async update(
    id: Id,
    changes: Partial<WorkflowDraft>,
  ): Promise<Result<Workflow, CompanyApiFailure>> {
    if (this.failure) return err(this.failure);
    const found = this.find(id);
    if (!found) return err(rejected(NOT_FOUND));
    const revised = reviseWorkflow(found, changes, this.next().now, this.isAgent);
    if (!revised.ok) return err(rejected(revised.error));
    this.custom[this.custom.indexOf(found)] = revised.value;
    return ok(revised.value);
  }

  async remove(id: Id): Promise<Result<void, CompanyApiFailure>> {
    if (this.failure) return err(this.failure);
    const found = this.find(id);
    if (!found) return err(rejected(NOT_FOUND));
    const deletable = ensureWorkflowDeletable(found);
    if (!deletable.ok) return err(rejected(deletable.error));
    this.custom.splice(this.custom.indexOf(found), 1);
    return ok(undefined);
  }

  async duplicate(id: Id, name?: string): Promise<Result<Workflow, CompanyApiFailure>> {
    if (this.failure) return err(this.failure);
    const source = this.find(id);
    if (!source) return err(rejected(NOT_FOUND));
    let chosen: string | undefined;
    if (name !== undefined) {
      const checked = checkWorkflowName(name);
      if (!checked.ok) return err(rejected(checked.error));
      chosen = checked.value;
    }
    const copy = duplicateWorkflow(source, this.next(), chosen);
    this.custom.push(copy);
    return ok(copy);
  }
}
