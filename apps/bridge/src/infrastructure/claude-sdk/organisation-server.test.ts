import { describe, expect, it } from "vitest";
import type { OrganisationCallbacks } from "../../application/ports/agent-session-launcher";
import {
  createOrganisationServer,
  CREATE_TASK_DESCRIPTION,
  CREATE_TASK_WORKFLOW_NOTE,
  CREATE_WORKFLOW_DESCRIPTION,
  LIST_TEAM_DESCRIPTION,
  LIST_WORKFLOWS_DESCRIPTION,
  organisationToolHandlers,
  START_WORKFLOW_DESCRIPTION,
} from "./organisation-server";

function callbacks(over: Partial<OrganisationCallbacks> = {}): OrganisationCallbacks {
  return {
    listTeam: () => ({ ok: true, text: "Équipe : Alice" }),
    createTask: () => Promise.resolve({ ok: true, text: "Tâche t9 créée" }),
    ...over,
  };
}

describe("organisationToolHandlers", () => {
  it("list_team rend le texte du cœur, sans erreur", async () => {
    const result = await organisationToolHandlers(callbacks()).listTeam();
    expect(result).toEqual({ content: [{ type: "text", text: "Équipe : Alice" }] });
  });

  it("create_task transmet l'entrée BRUTE au cœur et rend la confirmation", async () => {
    const seen: unknown[] = [];
    const handlers = organisationToolHandlers(
      callbacks({
        createTask: (input) => {
          seen.push(input);
          return Promise.resolve({ ok: true, text: "Tâche t9 créée" });
        },
      }),
    );
    const result = await handlers.createTask({ title: "Doc", agentId: "a2" });
    expect(seen).toEqual([{ title: "Doc", agentId: "a2" }]);
    expect(result.isError).toBeFalsy();
    expect(result.content).toEqual([{ type: "text", text: "Tâche t9 créée" }]);
  });

  it("un refus revient à l'agent comme erreur d'outil lisible", async () => {
    const result = await organisationToolHandlers(
      callbacks({ createTask: () => Promise.resolve({ ok: false, message: "Budget épuisé." }) }),
    ).createTask({ title: "Doc" });
    expect(result.isError).toBe(true);
    expect(result.content).toEqual([{ type: "text", text: "Budget épuisé." }]);
  });

  it("une exception du cœur devient une erreur d'outil, sans trace", async () => {
    const handlers = organisationToolHandlers(
      callbacks({
        createTask: () => Promise.reject(new Error("/home/u/secret/stack")),
        listTeam: () => {
          throw new Error("/home/u/secret/stack");
        },
      }),
    );
    for (const result of [await handlers.createTask({ title: "x" }), await handlers.listTeam()]) {
      expect(result.isError).toBe(true);
      expect(JSON.stringify(result)).not.toContain("secret");
    }
  });
});

describe("createOrganisationServer", () => {
  const server = createOrganisationServer(callbacks());
  const registered = (server.instance as unknown as { _registeredTools: Record<string, unknown> })
    ._registeredTools;

  it("serveur MCP en processus open_space_organisation avec list_team et create_task", () => {
    expect(server).toMatchObject({ type: "sdk", name: "open_space_organisation" });
    expect(Object.keys(registered)).toEqual(["list_team", "create_task"]);
  });

  it("les descriptions disent que list_team ne fait que lire et que create_task crée sans validation", () => {
    expect(LIST_TEAM_DESCRIPTION).toMatch(/lecture/i);
    expect(CREATE_TASK_DESCRIPTION).toMatch(/directement|sans/i);
    expect(CREATE_TASK_DESCRIPTION).toMatch(/list_team/);
  });
});

function withWorkflows(over: Partial<NonNullable<OrganisationCallbacks["workflows"]>> = {}) {
  return callbacks({
    workflows: {
      listWorkflows: () => ({ ok: true, text: "Revue de code (w1)" }),
      createWorkflow: () => Promise.resolve({ ok: true, text: "Workflow w9 créé" }),
      startWorkflow: () => Promise.resolve({ ok: true, text: "Exécution r1 lancée" }),
      ...over,
    },
  });
}

describe("organisationToolHandlers — workflows (#213)", () => {
  it("list_workflows rend le texte du cœur", async () => {
    const result = await organisationToolHandlers(withWorkflows()).listWorkflows();
    expect(result).toEqual({ content: [{ type: "text", text: "Revue de code (w1)" }] });
  });

  it("create_workflow et start_workflow transmettent l'entrée BRUTE au cœur", async () => {
    const seen: unknown[] = [];
    const handlers = organisationToolHandlers(
      withWorkflows({
        createWorkflow: (input) => {
          seen.push(input);
          return Promise.resolve({ ok: true, text: "w9" });
        },
        startWorkflow: (input) => {
          seen.push(input);
          return Promise.resolve({ ok: true, text: "r1" });
        },
      }),
    );
    const draft = { name: "x", steps: [] };
    expect((await handlers.createWorkflow(draft)).content).toEqual([{ type: "text", text: "w9" }]);
    await handlers.startWorkflow({ workflowId: "w1", taskId: "t9" });
    expect(seen).toEqual([draft, { workflowId: "w1", taskId: "t9" }]);
  });

  it("un refus revient à l'agent comme erreur d'outil lisible", async () => {
    const handlers = organisationToolHandlers(
      withWorkflows({
        createWorkflow: () =>
          Promise.resolve({ ok: false, message: "« steps » : Une boucle doit être contrôlée." }),
      }),
    );
    const result = await handlers.createWorkflow({});
    expect(result.isError).toBe(true);
    expect(result.content).toEqual([
      { type: "text", text: "« steps » : Une boucle doit être contrôlée." },
    ]);
  });

  it("une exception du cœur devient une erreur d'outil, sans trace", async () => {
    const handlers = organisationToolHandlers(
      withWorkflows({
        listWorkflows: () => {
          throw new Error("/home/u/secret/stack");
        },
        createWorkflow: () => Promise.reject(new Error("/home/u/secret/stack")),
        startWorkflow: () => Promise.reject(new Error("/home/u/secret/stack")),
      }),
    );
    for (const result of [
      await handlers.listWorkflows(),
      await handlers.createWorkflow({}),
      await handlers.startWorkflow({}),
    ]) {
      expect(result.isError).toBe(true);
      expect(JSON.stringify(result)).not.toContain("secret");
    }
  });

  it("sans les workflows, les gestionnaires répondent par une erreur d'outil", async () => {
    const handlers = organisationToolHandlers(callbacks());
    for (const result of [
      await handlers.listWorkflows(),
      await handlers.createWorkflow({}),
      await handlers.startWorkflow({}),
    ]) {
      expect(result.isError).toBe(true);
    }
  });
});

describe("createOrganisationServer — workflows (#213)", () => {
  const registered = (server: ReturnType<typeof createOrganisationServer>) =>
    Object.keys(
      (server.instance as unknown as { _registeredTools: Record<string, unknown> })
        ._registeredTools,
    );

  it("avec les workflows : cinq outils, dans l'ordre de organisationTools", () => {
    expect(registered(createOrganisationServer(withWorkflows()))).toEqual([
      "list_team",
      "create_task",
      "list_workflows",
      "create_workflow",
      "start_workflow",
    ]);
  });

  it("sans les workflows : seulement list_team et create_task", () => {
    expect(registered(createOrganisationServer(callbacks()))).toEqual(["list_team", "create_task"]);
  });

  it("les descriptions : list_workflows en lecture, create_workflow sans validation avec le format, start_workflow sur une tâche créée", () => {
    expect(LIST_WORKFLOWS_DESCRIPTION).toMatch(/lecture/i);
    expect(CREATE_WORKFLOW_DESCRIPTION).toMatch(/directement|sans/i);
    expect(CREATE_WORKFLOW_DESCRIPTION).toMatch(/list_workflows/);
    expect(CREATE_WORKFLOW_DESCRIPTION).toMatch(/check/);
    expect(START_WORKFLOW_DESCRIPTION).toMatch(/create_task/);
    expect(START_WORKFLOW_DESCRIPTION).toMatch(/même tâche|créée/i);
    expect(CREATE_TASK_WORKFLOW_NOTE).toMatch(/workflowId/);
    expect(CREATE_TASK_DESCRIPTION).not.toMatch(/workflowId/);
  });
});
