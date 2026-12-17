import { describe, expect, it } from "vitest";
import type { OrganisationCallbacks } from "../../application/ports/agent-session-launcher";
import {
  createOrganisationServer,
  CREATE_TASK_DESCRIPTION,
  LIST_TEAM_DESCRIPTION,
  organisationToolHandlers,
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
