import type { Id } from "@open-space/shared/domain";
import type { CompanyApiFailure } from "../application/company-api";
import type { ToolsApi } from "../application/tools-api";
import { err, ok, type Result } from "../domain/result";
import { addTool, type ToolDraft, type ToolRef } from "../domain/tool";
import type { ToolAccess } from "../domain/tool-access";

/** Faux en mémoire du port (tests et développement) : les règles du domaine, les accès retenus. */
export class FakeToolsApi implements ToolsApi {
  readonly officeAccess: Record<string, ToolAccess> = {};
  readonly agentAccess: Record<string, ToolAccess> = {};
  private tools: ToolRef[];

  constructor(
    tools: readonly ToolRef[] = [],
    private readonly failure: CompanyApiFailure | null = null,
  ) {
    this.tools = [...tools];
  }

  async list(): Promise<Result<ToolRef[], CompanyApiFailure>> {
    return this.failure ? err(this.failure) : ok([...this.tools]);
  }

  async add(draft: ToolDraft): Promise<Result<ToolRef, CompanyApiFailure>> {
    if (this.failure) return err(this.failure);
    const added = addTool(this.tools, draft);
    if (!added.ok) {
      const { code, message } = added.error;
      const field = "field" in added.error ? added.error.field : undefined;
      return err({ kind: "rejected", code, message, ...(field ? { field } : {}) });
    }
    this.tools.push(added.value);
    return ok(added.value);
  }

  async remove(toolId: string): Promise<Result<void, CompanyApiFailure>> {
    if (this.failure) return err(this.failure);
    this.tools = this.tools.filter((tool) => tool.id !== toolId);
    return ok(undefined);
  }

  async setOfficeAccess(
    officeId: Id,
    access: ToolAccess,
  ): Promise<Result<void, CompanyApiFailure>> {
    if (this.failure) return err(this.failure);
    this.officeAccess[officeId] = access;
    return ok(undefined);
  }

  async setAgentAccess(agentId: Id, access: ToolAccess): Promise<Result<void, CompanyApiFailure>> {
    if (this.failure) return err(this.failure);
    this.agentAccess[agentId] = access;
    return ok(undefined);
  }
}
