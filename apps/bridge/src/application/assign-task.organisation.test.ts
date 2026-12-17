import { describe, expect, it } from "vitest";
import { organisationContext } from "../testing/organisation-fixtures";
import { assignCommand, createHarness } from "../testing/session-harness";

const CREATE_TASK = "mcp__open_space_organisation__create_task";
const LIST_TEAM = "mcp__open_space_organisation__list_team";

describe("AssignTask — outils d'organisation (#212)", () => {
  it("sans contexte d'organisation : aucun outil d'organisation, outil non autorisé d'office", async () => {
    const h = createHarness();
    h.core.assignTask.execute(assignCommand());
    const { callbacks } = h.launcher.launches[0]!;
    expect(callbacks.organisation).toBeUndefined();
    expect(await callbacks.guard({ tool: CREATE_TASK, input: {} })).toEqual({ decision: "ask" });
  });

  it.each(["ask_always", "auto_read_only"] as const)(
    "avec le contexte (agent en %s) : outils exposés, exécutés sans aucune demande",
    async (toolApproval) => {
      const h = createHarness();
      h.core.assignTask.execute(
        assignCommand({ organisation: organisationContext(), spec: { toolApproval } }),
      );
      const { callbacks } = h.launcher.launches[0]!;
      expect(callbacks.organisation).toBeDefined();
      for (const tool of [CREATE_TASK, LIST_TEAM]) {
        expect(await callbacks.guard({ tool, input: {} })).toEqual({ decision: "none" });
        const verdict = await callbacks.askPermission(
          { tool, input: {}, toolUseId: "u1" },
          new AbortController().signal,
        );
        expect(verdict).toEqual({ behavior: "allow" });
      }
      expect(h.publisher.ofKind("PermissionRequested")).toHaveLength(0);
    },
  );

  it("les connecteurs en « jamais » et une liste d'outils demandables vide n'y changent rien", async () => {
    const h = createHarness();
    h.core.assignTask.execute(
      assignCommand({
        organisation: organisationContext(),
        spec: { requestableTools: [], connectorLevels: { github: "never" } },
      }),
    );
    const { callbacks } = h.launcher.launches[0]!;
    expect(await callbacks.guard({ tool: CREATE_TASK, input: {} })).toEqual({ decision: "none" });
  });

  it("list_team rend l'équipe du contexte, en lecture seule", () => {
    const h = createHarness();
    h.core.assignTask.execute(assignCommand({ organisation: organisationContext() }));
    const result = h.launcher.launches[0]!.callbacks.organisation!.listTeam();
    expect(result).toMatchObject({ ok: true, text: expect.stringContaining("Alice") });
    expect(h.publisher.ofKind("AgentActionRequested")).toHaveLength(0);
  });
});
