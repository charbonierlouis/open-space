import { describe, expect, it } from "vitest";
import type { ToolRef } from "../domain/tools/tool-ref";
import { assignCommand, createHarness } from "../testing/session-harness";
import { PLUGINS_ROOT, pluginRef } from "../testing/tool-harness";

/** Plugin présent dans le dossier des plugins des tests. */
function plugin(h: ReturnType<typeof createHarness>, id: string): ToolRef {
  h.tools.fs.addDir(`${PLUGINS_ROOT}/${id}`);
  return pluginRef({ id, name: id, path: id });
}

function linkAll(h: ReturnType<typeof createHarness>, refs: ToolRef[]): void {
  for (const ref of refs) {
    const inspection = h.tools.core.inspector.inspect(ref);
    if (inspection.outcome !== "ready") throw new Error("attendu : ready");
    h.tools.registry.approve(ref.id, inspection.fingerprint);
  }
}

describe("AssignTask : outils de la session (#117, #290)", () => {
  it("sans outils : session inchangée (aucun outil, pas d'unavailableTools)", () => {
    const h = createHarness();
    h.core.assignTask.execute(assignCommand());
    expect(h.launcher.launches[0]!.request.tools).toEqual([]);
    expect(h.launcher.launches[0]!.request.unavailableTools).toEqual([]);
    expect(h.publisher.ofKind("TaskStarted")[0]).not.toHaveProperty("unavailableTools");
  });

  it("plugins reliés : la session ne reçoit que ceux-là, avec leur chemin réel", () => {
    const h = createHarness();
    const a = plugin(h, "a");
    linkAll(h, [a]);
    h.core.assignTask.execute(assignCommand({ tools: [a] }));
    expect(h.launcher.launches[0]!.request.tools).toEqual([
      expect.objectContaining({ kind: "plugin", id: "a", path: `${PLUGINS_ROOT}/a` }),
    ]);
    expect(h.publisher.ofKind("TaskStarted")[0]).not.toHaveProperty("unavailableTools");
  });

  it("plugins non reliés : la session démarre quand même, task.started les liste", () => {
    const h = createHarness();
    const a = plugin(h, "a");
    const b = plugin(h, "b");
    linkAll(h, [a]);
    h.core.assignTask.execute(assignCommand({ tools: [a, b] }));
    const { request } = h.launcher.launches[0]!;
    expect(request.tools.map((t) => t.id)).toEqual(["a"]);
    expect(request.unavailableTools).toEqual([{ toolId: "b", status: "unlinked" }]);
    expect(h.publisher.ofKind("TaskStarted")[0]).toMatchObject({
      unavailableTools: [{ toolId: "b", status: "unlinked" }],
    });
  });

  it("n'affiche jamais d'invite et n'autorise rien", () => {
    const h = createHarness();
    h.core.assignTask.execute(assignCommand({ tools: [plugin(h, "a"), plugin(h, "b")] }));
    expect(h.tools.consent.asked).toHaveLength(0);
    expect(h.tools.registry.approvals.size).toBe(0);
    expect(h.publisher.ofKind("ToolStatusChanged")).toEqual([]);
  });

  it("un agent sans le plugin b dans sa liste ne le reçoit pas", () => {
    const h = createHarness();
    const a = plugin(h, "a");
    const b = plugin(h, "b");
    linkAll(h, [a, b]);
    h.core.assignTask.execute(assignCommand({ tools: [a] }));
    expect(h.launcher.launches[0]!.request.tools.map((t) => t.id)).toEqual(["a"]);
  });

  it("tâche refusée (agent occupé) : aucune sélection d'outils", () => {
    const h = createHarness();
    h.core.assignTask.execute(assignCommand());
    h.core.assignTask.execute(
      assignCommand({ taskId: "t2", attemptId: "at2", tools: [plugin(h, "a")] }),
    );
    expect(h.publisher.ofKind("TaskRejected")).toHaveLength(1);
    expect(h.launcher.launches).toHaveLength(1);
  });
});
