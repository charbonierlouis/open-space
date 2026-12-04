import { describe, expect, it, vi } from "vitest";
import type { BrowserEvent } from "../domain/browser/events";
import {
  createHarness,
  startBrowserTask,
  assignCommand,
  type SessionHarness,
} from "../testing/session-harness";

const watch = (h: SessionHarness, watcher: string, agent: string) => {
  const sent: BrowserEvent[] = [];
  const result = h.core.watchBrowser.execute(watcher, agent, (event) => sent.push(event));
  return { result, sent };
};

describe("WatchBrowser / UnwatchBrowser", () => {
  it("sans session : état idle sans tâche, aucun journal, réponse à l'émetteur seul", () => {
    const h = createHarness();
    const { result, sent } = watch(h, "c1", "a1");
    expect(result).toBe("ok");
    expect(sent).toEqual([{ kind: "BrowserStateChanged", agentId: "a1", state: "idle" }]);
    // Rien n'est diffusé aux autres connexions.
    expect(h.publisher.events).toEqual([]);
  });

  it("session en cours : état courant puis rejeu du journal, de la plus ancienne à la plus récente", async () => {
    const h = createHarness();
    const { run } = startBrowserTask(h);
    await run("navigate", { url: "https://example.com/a" });
    await run("snapshot");
    const before = h.publisher.events.length;

    const { sent } = watch(h, "c1", "a1");
    expect(sent.map((e) => e.kind)).toEqual([
      "BrowserStateChanged",
      "BrowserActionRecorded",
      "BrowserActionRecorded",
    ]);
    expect(sent[0]).toMatchObject({
      state: "active",
      taskId: "t1",
      url: "https://example.com/a",
    });
    expect(
      sent.slice(1).map((e) => (e.kind === "BrowserActionRecorded" ? e.entry.kind : "")),
    ).toEqual(["navigate", "snapshot"]);
    expect(h.publisher.events).toHaveLength(before);
  });

  it("rejoue au plus les 50 dernières entrées", async () => {
    const h = createHarness();
    const { run } = startBrowserTask(h);
    for (let i = 0; i < 60; i += 1) await run("snapshot");
    const { sent } = watch(h, "c1", "a1");
    expect(sent.filter((e) => e.kind === "BrowserActionRecorded")).toHaveLength(50);
  });

  it("l'entrée provisoire d'une action sensible en attente est rejouée telle quelle", async () => {
    const h = createHarness();
    h.driver.setup = (page) =>
      page.elements.set("e1", {
        tag: "button",
        type: "submit",
        name: "Go",
        inForm: true,
        download: false,
      });
    const { run } = startBrowserTask(h);
    void run("click", { ref: "e1" });
    await vi.waitFor(() => expect(h.publisher.ofKind("PermissionRequested")).toHaveLength(1));
    const { sent } = watch(h, "c1", "a1");
    expect(sent[1]).toMatchObject({
      entry: { outcome: "awaiting_permission", requestId: "req-1" },
    });
  });

  it("au plus quatre agents par connexion ; le cinquième est refusé, rien n'est envoyé", () => {
    const h = createHarness();
    for (const agent of ["a1", "a2", "a3", "a4"]) expect(watch(h, "c1", agent).result).toBe("ok");
    const fifth = watch(h, "c1", "a5");
    expect(fifth.result).toBe("limit_reached");
    expect(fifth.sent).toEqual([]);
    // Un agent déjà regardé n'occupe pas une place de plus ; une autre connexion a sa propre liste.
    expect(watch(h, "c1", "a2").result).toBe("ok");
    expect(watch(h, "c2", "a5").result).toBe("ok");
  });

  it("unwatch libère une place et cesse de regarder", () => {
    const h = createHarness();
    for (const agent of ["a1", "a2", "a3", "a4"]) watch(h, "c1", agent);
    h.core.unwatchBrowser.execute("c1", "a1");
    expect(h.audience.isWatched("a1")).toBe(false);
    expect(watch(h, "c1", "a5").result).toBe("ok");
  });

  it("regarder vaut pour les sessions suivantes : le registre survit à la tâche", async () => {
    const h = createHarness();
    watch(h, "c1", "a1");
    const { run } = startBrowserTask(h);
    await run("snapshot");
    h.core.interruptAgent.execute("a1");
    await vi.waitFor(() => expect(h.driver.pages[0]!.closed).toBe(true));
    expect(h.audience.isWatched("a1")).toBe(true);
  });

  it("après la tâche : état idle sans journal", async () => {
    const h = createHarness();
    const { run } = startBrowserTask(h);
    await run("snapshot");
    h.core.interruptAgent.execute("a1");
    await vi.waitFor(() => expect(h.driver.pages[0]!.closed).toBe(true));
    const { sent } = watch(h, "c1", "a1");
    expect(sent).toEqual([{ kind: "BrowserStateChanged", agentId: "a1", state: "idle" }]);
  });

  it("agent avec tâche sans navigateur : idle, avec la tâche", () => {
    const h = createHarness();
    h.core.assignTask.execute(assignCommand());
    const { sent } = watch(h, "c1", "a1");
    expect(sent).toEqual([{ kind: "BrowserStateChanged", agentId: "a1", state: "idle" }]);
  });
});
