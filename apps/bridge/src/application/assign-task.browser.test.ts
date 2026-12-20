import { describe, expect, it } from "vitest";
import {
  BROWSER_EXECUTABLE,
  BROWSER_REF,
  assignCommand,
  createHarness,
} from "../testing/session-harness";
import { remoteRef } from "../testing/tool-harness";

describe("AssignTask — navigateur piloté (#120)", () => {
  it("outil browser relié : la session reçoit le navigateur, sans outil externe chargé", () => {
    const h = createHarness();
    h.tools.locator.executable = BROWSER_EXECUTABLE;
    h.core.assignTask.execute(assignCommand({ tools: [BROWSER_REF] }));
    const { request } = h.launcher.launches[0]!;
    expect(request.browser).toBe(true);
    expect(request.tools).toEqual([]);
    expect(request.unavailableTools).toEqual([]);
    expect(h.publisher.ofKind("TaskStarted")[0]).not.toHaveProperty("unavailableTools");
    // Rien n'est lancé au démarrage de la tâche.
    expect(h.driver.launches).toHaveLength(0);
  });

  it("navigateur introuvable : session sans navigateur, task.started le liste comme indisponible", () => {
    const h = createHarness();
    h.core.assignTask.execute(assignCommand({ tools: [BROWSER_REF] }));
    expect(h.launcher.launches[0]!.request.browser).toBe(false);
    expect(h.publisher.ofKind("TaskStarted")[0]).toMatchObject({
      unavailableTools: [{ toolId: "browser", status: "unlinked" }],
    });
    expect(h.tools.consent.asked).toHaveLength(0);
    expect(h.tools.installer.calls).toBe(0);
  });

  it("outil browser absent des outils effectifs : pas de navigateur, même avec une politique", () => {
    const h = createHarness();
    h.tools.locator.executable = BROWSER_EXECUTABLE;
    h.core.assignTask.execute(
      assignCommand({ tools: [remoteRef()], browser: { allowedDomains: ["example.com"] } }),
    );
    expect(h.launcher.launches[0]!.request.browser).toBe(false);
  });

  it("garde : les outils du navigateur sont auto-approuvés par la session (ils se gardent eux-mêmes)", async () => {
    const h = createHarness();
    h.tools.locator.executable = BROWSER_EXECUTABLE;
    h.core.assignTask.execute(assignCommand({ tools: [BROWSER_REF] }));
    const { callbacks } = h.launcher.launches[0]!;
    for (const tool of ["navigate", "click", "type", "snapshot", "screenshot"]) {
      expect(
        await callbacks.guard({ tool: `mcp__open_space_browser__${tool}`, input: {} }),
      ).toEqual({
        decision: "none",
      });
    }
  });

  it("garde : sans navigateur dans la session, ces noms restent soumis à l'utilisateur", async () => {
    const h = createHarness();
    h.core.assignTask.execute(assignCommand());
    const { callbacks } = h.launcher.launches[0]!;
    expect(await callbacks.guard({ tool: "mcp__open_space_browser__click", input: {} })).toEqual({
      decision: "ask",
    });
  });

  it("garde : un autre outil du même serveur ou d'un autre serveur n'est pas auto-approuvé", async () => {
    const h = createHarness();
    h.tools.locator.executable = BROWSER_EXECUTABLE;
    h.core.assignTask.execute(
      assignCommand({ tools: [BROWSER_REF], spec: { toolApproval: "auto_read_only" } }),
    );
    const { callbacks } = h.launcher.launches[0]!;
    for (const tool of ["mcp__open_space_browser__eval", "mcp__github__click", "Bash"]) {
      expect(await callbacks.guard({ tool, input: {} })).toEqual({ decision: "ask" });
    }
  });

  it("l'auto-approbation lecture seule des connecteurs ne s'applique jamais au serveur du navigateur", async () => {
    const h = createHarness();
    h.tools.locator.executable = BROWSER_EXECUTABLE;
    h.core.assignTask.execute(
      assignCommand({ tools: [BROWSER_REF], spec: { toolApproval: "auto_read_only" } }),
    );
    const { callbacks } = h.launcher.launches[0]!;
    // Un statut rapporté sous le nom du serveur du navigateur ne marque aucun outil « lecture seule ».
    callbacks.reportMcpServers([
      { name: "open_space_browser", status: "connected", source: "sdk", readOnlyTools: ["click"] },
    ]);
    const verdict = callbacks.askPermission(
      { tool: "mcp__open_space_browser__click", input: {}, toolUseId: "u1" },
      new AbortController().signal,
    );
    expect(h.publisher.ofKind("PermissionRequested")).toHaveLength(1);
    h.core.respondToPermission.execute("req-1", false);
    expect(await verdict).toMatchObject({ behavior: "deny" });
  });
});
