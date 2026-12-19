import { describe, expect, it, vi } from "vitest";
import { assignCommand, createHarness } from "../testing/session-harness";

describe("AssignTask : Claude non connecté (#216)", () => {
  it("un flux en erreur d'authentification : not_signed_in, message du bridge", async () => {
    const h = createHarness();
    h.core.assignTask.execute(assignCommand());
    h.launcher.launches[0]!.fail(new Error("Not logged in · Please run /login"));
    await vi.waitFor(() => expect(h.core.activeCount).toBe(0));
    expect(h.publisher.ofKind("TaskFailed")).toEqual([
      expect.objectContaining({
        reason: "not_signed_in",
        message: "Claude n'est pas connecté sur cet ordinateur",
      }),
    ]);
  });

  it("échec synchrone au lancement dû à l'authentification : not_signed_in", async () => {
    const h = createHarness();
    h.launcher.launchError = new Error("Invalid API key · Please run /login");
    h.core.assignTask.execute(assignCommand());
    await vi.waitFor(() => expect(h.core.activeCount).toBe(0));
    expect(h.publisher.ofKind("TaskFailed")).toEqual([
      expect.objectContaining({ reason: "not_signed_in" }),
    ]);
  });

  it("un échec « failed / not_signed_in » du moteur est relayé tel quel", async () => {
    const h = createHarness();
    h.core.assignTask.execute(assignCommand());
    h.launcher.launches[0]!.push({
      kind: "failed",
      reason: "not_signed_in",
      message: "Claude n'est pas connecté sur cet ordinateur",
    });
    await vi.waitFor(() => expect(h.core.activeCount).toBe(0));
    expect(h.publisher.labels()).toContain("TaskFailed:not_signed_in");
  });
});
