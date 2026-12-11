import { FORBIDDEN_TOOL_MESSAGE } from "@open-space/shared/domain";
import { describe, expect, it } from "vitest";
import { assignCommand, createHarness } from "../testing/session-harness";

const readOnly = { allowedTools: ["Read"], requestableTools: [] as string[] };

function start(spec: Parameters<typeof assignCommand>[0] = {}) {
  const h = createHarness();
  h.core.assignTask.execute(assignCommand(spec));
  return { h, guard: h.launcher.launches[0]!.callbacks.guard };
}

describe("AssignTask : outils interdits (#69)", () => {
  it("la garde refuse un outil hors des capacités cochées, avec le message commun", async () => {
    const { guard } = start({ spec: readOnly });
    expect(await guard({ tool: "Write", input: { file_path: "a.txt", content: "x" } })).toEqual({
      decision: "deny",
      cause: "forbidden",
      reason: FORBIDDEN_TOOL_MESSAGE,
    });
    expect(await guard({ tool: "Bash", input: { command: "ls" } })).toMatchObject({
      decision: "deny",
    });
  });

  it("un outil coché « vous demande avant » reste soumis à l'utilisateur", async () => {
    const { guard } = start({ spec: { ...readOnly, requestableTools: ["Bash"] } });
    expect(await guard({ tool: "Bash", input: { command: "ls" } })).toEqual({ decision: "ask" });
  });

  it("le refus ne publie ni demande de permission ni activité d'attente", async () => {
    const { h, guard } = start({ spec: readOnly });
    await guard({ tool: "Write", input: { file_path: "a.txt" } });
    expect(h.publisher.ofKind("PermissionRequested")).toEqual([]);
    expect(JSON.stringify(h.publisher.ofKind("AgentActivityChanged"))).not.toContain(
      "waiting_permission",
    );
  });

  it("journalise l'agent et le nom de l'outil, jamais son entrée", async () => {
    const { h, guard } = start({ spec: readOnly });
    await guard({ tool: "Bash", input: { command: "echo SECRET-VALUE" } });
    expect(h.logger.infos).toHaveLength(1);
    expect(h.logger.infos[0]).toContain("a1");
    expect(h.logger.infos[0]).toContain("Bash");
    expect(h.logger.infos.join("\n")).not.toContain("SECRET-VALUE");
  });

  it("ne journalise rien pour un outil permis ni sans liste", async () => {
    const { h, guard } = start({ spec: readOnly });
    await guard({ tool: "Read", input: { file_path: "a.txt" } });
    expect(h.logger.infos).toEqual([]);
    const legacy = start({ spec: { allowedTools: ["Read"] } });
    expect(await legacy.guard({ tool: "Bash", input: {} })).toEqual({ decision: "ask" });
    expect(legacy.h.logger.infos).toEqual([]);
  });
});
