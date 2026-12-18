import { describe, expect, it } from "vitest";
import { organisationContext, workflowsContext } from "../../testing/organisation-fixtures";
import { validateAgentTaskCreation } from "./agent-task-creation";

const withWorkflows = organisationContext({ workflows: workflowsContext() });

describe("validateAgentTaskCreation — workflowId (#213)", () => {
  it("avec le contexte des workflows : workflowId transmis (même hors catalogue : workflow créé pendant la session)", () => {
    for (const workflowId of ["w1", "w-cree-en-session"]) {
      expect(
        validateAgentTaskCreation({ title: "Doc", workflowId: ` ${workflowId} ` }, withWorkflows),
      ).toEqual({ ok: true, action: { kind: "create_task", title: "Doc", workflowId } });
    }
  });

  it("sans workflowId : l'action n'en porte pas la clé", () => {
    const result = validateAgentTaskCreation({ title: "Doc" }, withWorkflows);
    expect(result.ok && "workflowId" in result.action).toBe(false);
  });

  it.each([
    ["agentId", { agentId: "a2" }],
    ["officeId", { officeId: "o1" }],
  ])("workflowId avec %s : refusé (le workflow décide)", (_n, extra) => {
    expect(
      validateAgentTaskCreation({ title: "Doc", workflowId: "w1", ...extra }, withWorkflows),
    ).toMatchObject({ ok: false, message: expect.stringMatching(/workflowId/) });
  });

  it.each([
    ["vide", ""],
    ["non textuel", 3],
    ["trop long", "w".repeat(256)],
    ["avec saut de ligne", "w\n1"],
  ])("workflowId %s : refusé", (_n, workflowId) => {
    expect(validateAgentTaskCreation({ title: "Doc", workflowId }, withWorkflows)).toMatchObject({
      ok: false,
      message: expect.stringMatching(/workflowId/),
    });
  });

  it("sans le contexte des workflows : workflowId refusé, jamais ignoré en silence", () => {
    expect(
      validateAgentTaskCreation({ title: "Doc", workflowId: "w1" }, organisationContext()),
    ).toMatchObject({ ok: false, message: expect.stringMatching(/workflow/) });
  });
});
