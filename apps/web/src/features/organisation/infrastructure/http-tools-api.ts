import type { Id } from "@open-space/shared/domain";
import type { CompanyApiFailure } from "../application/company-api";
import type { ToolsApi } from "../application/tools-api";
import { err, ok, type Result } from "../domain/result";
import type { ToolDraft, ToolRef } from "../domain/tool";
import type { ToolAccess } from "../domain/tool-access";
import type { FetchLike } from "./http-company-api";
import { toTool } from "./http-organisation-api";
import { isObject, JSON_HEADERS, sendJson, UNAVAILABLE } from "./http-json";

const NO_STORE = { cache: "no-store" } as const;

/** Adapter du port `ToolsApi` par `fetch` (même origine). */
export class HttpToolsApi implements ToolsApi {
  constructor(private readonly fetchFn: FetchLike) {}

  async list(): Promise<Result<ToolRef[], CompanyApiFailure>> {
    const response = await sendJson(this.fetchFn, "/api/company/tools", NO_STORE);
    if (!response.ok) return response;
    const { body } = response.value;
    if (!isObject(body) || !Array.isArray(body.tools)) return err(UNAVAILABLE);
    const tools = body.tools.map(toTool);
    return tools.every((tool) => tool !== null) ? ok(tools) : err(UNAVAILABLE);
  }

  async add(draft: ToolDraft): Promise<Result<ToolRef, CompanyApiFailure>> {
    const response = await sendJson(this.fetchFn, "/api/company/tools", {
      ...NO_STORE,
      method: "POST",
      headers: JSON_HEADERS,
      body: JSON.stringify(draft),
    });
    if (!response.ok) return response;
    const { body } = response.value;
    const tool = isObject(body) ? toTool(body.tool) : null;
    return tool ? ok(tool) : err(UNAVAILABLE);
  }

  async remove(toolId: string): Promise<Result<void, CompanyApiFailure>> {
    const response = await sendJson(
      this.fetchFn,
      `/api/company/tools/${encodeURIComponent(toolId)}`,
      { ...NO_STORE, method: "DELETE" },
    );
    return response.ok ? ok(undefined) : response;
  }

  setOfficeAccess(officeId: Id, access: ToolAccess): Promise<Result<void, CompanyApiFailure>> {
    return this.put(`/api/offices/${encodeURIComponent(officeId)}/tools`, access);
  }

  setAgentAccess(agentId: Id, access: ToolAccess): Promise<Result<void, CompanyApiFailure>> {
    return this.put(`/api/agents/${encodeURIComponent(agentId)}/tools`, access);
  }

  private async put(url: string, access: ToolAccess): Promise<Result<void, CompanyApiFailure>> {
    const response = await sendJson(this.fetchFn, url, {
      ...NO_STORE,
      method: "PUT",
      headers: JSON_HEADERS,
      body: JSON.stringify(
        access.mode === "inherit"
          ? { mode: "inherit" }
          : { mode: "explicit", toolIds: [...access.toolIds] },
      ),
    });
    return response.ok ? ok(undefined) : response;
  }
}
