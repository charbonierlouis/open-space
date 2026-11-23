import { describe, expect, it } from "vitest";
import { assignCommand, createHarness } from "../testing/session-harness";

describe("RespondToPermission", () => {
  it("renvoie false pour une demande inconnue", () => {
    const h = createHarness();
    expect(h.core.respondToPermission.execute("inconnue", true)).toBe(false);
    expect(h.publisher.events).toEqual([]);
  });

  it("la première réponse l'emporte : la seconde renvoie false", () => {
    const h = createHarness();
    h.core.assignTask.execute(assignCommand());
    const launch = h.launcher.launches[0]!;
    void launch.callbacks.askPermission(
      { tool: "Bash", input: { command: "ls" }, toolUseId: "u1" },
      launch.signal,
    );
    expect(h.core.respondToPermission.execute("req-1", true)).toBe(true);
    expect(h.core.respondToPermission.execute("req-1", false)).toBe(false);
    expect(h.publisher.ofKind("PermissionResolved")).toHaveLength(1);
  });

  it("une demande résolue par la fin de la tâche n'est plus connue", () => {
    const h = createHarness();
    h.core.assignTask.execute(assignCommand());
    const launch = h.launcher.launches[0]!;
    void launch.callbacks.askPermission(
      { tool: "Bash", input: {}, toolUseId: "u1" },
      launch.signal,
    );
    h.core.interruptAgent.execute("a1");
    expect(h.core.respondToPermission.execute("req-1", true)).toBe(false);
  });

  it("une demande expirée n'est plus connue : la réponse tardive renvoie false", () => {
    const h = createHarness();
    h.core.assignTask.execute(assignCommand());
    const launch = h.launcher.launches[0]!;
    void launch.callbacks.askPermission(
      { tool: "Bash", input: {}, toolUseId: "u1" },
      launch.signal,
    );
    h.scheduler.fireAll();
    expect(h.core.respondToPermission.execute("req-1", true)).toBe(false);
    expect(h.publisher.ofKind("PermissionResolved").map((e) => e.outcome)).toEqual(["timeout"]);
  });
});
