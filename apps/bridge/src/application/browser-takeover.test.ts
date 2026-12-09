import { describe, expect, it } from "vitest";
import { createHarness, startBrowserTask, type SessionHarness } from "../testing/session-harness";

const settle = () => new Promise<void>((resolve) => setImmediate(resolve));
const states = (h: SessionHarness) => h.publisher.ofKind("BrowserStateChanged").map((e) => e.state);

async function activeBrowser(h: SessionHarness) {
  const task = startBrowserTask(h);
  await task.run("navigate", { url: "https://example.com/a" });
  return { ...task, page: h.driver.pages[0]! };
}

describe("TakeOverBrowser : prendre la main", () => {
  it("rouvre l'état de la page dans une fenêtre visible, ferme la fenêtre invisible", async () => {
    const h = createHarness();
    const { page } = await activeBrowser(h);
    page.storage = { cookies: [{ name: "sid", value: "x" }] };

    expect(await h.core.takeOverBrowser.execute("a1")).toBe("ok");

    expect(h.driver.launches).toHaveLength(2);
    expect(h.driver.launches[1]).toMatchObject({
      visible: true,
      restore: {
        url: "https://example.com/a",
        storage: { cookies: [{ name: "sid", value: "x" }] },
      },
    });
    expect(h.driver.launches[0]!.visible).toBeUndefined();
    expect(page.closed).toBe(true);
    expect(h.driver.pages[1]!.closed).toBe(false);
  });

  it("annonce taken_over avec l'URL et une phrase", async () => {
    const h = createHarness();
    await activeBrowser(h);
    await h.core.takeOverBrowser.execute("a1");
    expect(h.publisher.ofKind("BrowserStateChanged").at(-1)).toMatchObject({
      agentId: "a1",
      taskId: "t1",
      state: "taken_over",
      url: "https://example.com/a",
      message: "Prise de main : fenêtre ouverte sur l'ordinateur",
    });
  });

  it("refuse sans navigateur actif (pas de session, pas encore lancé, arrêté, déjà pris)", async () => {
    const h = createHarness();
    expect(await h.core.takeOverBrowser.execute("a1")).toBe("not_active");
    startBrowserTask(h);
    expect(await h.core.takeOverBrowser.execute("a1")).toBe("not_active");
    expect(h.driver.launches).toHaveLength(0);

    const h2 = createHarness();
    await activeBrowser(h2);
    await h2.core.stopBrowser.execute("a1");
    expect(await h2.core.takeOverBrowser.execute("a1")).toBe("not_active");

    const h3 = createHarness();
    await activeBrowser(h3);
    await h3.core.takeOverBrowser.execute("a1");
    expect(await h3.core.takeOverBrowser.execute("a1")).toBe("not_active");
    expect(h3.driver.launches).toHaveLength(2);
  });

  it("si la fenêtre ne s'ouvre pas, l'agent garde son navigateur et reste actif", async () => {
    const h = createHarness();
    const { page, run } = await activeBrowser(h);
    h.driver.visibleLaunchError = new Error("pas d'écran");
    expect(await h.core.takeOverBrowser.execute("a1")).toBe("failed");
    expect(page.closed).toBe(false);
    expect(states(h).at(-1)).toBe("active");
    expect(h.logger.errors.join("\n")).toContain("pas d'écran");
    expect((await run("snapshot")).ok).toBe(true);
  });

  it("l'agent attend : un outil appelé pendant la prise de main ne s'exécute qu'à la reprise, dans la fenêtre visible", async () => {
    const h = createHarness();
    const { run } = await activeBrowser(h);
    await h.core.takeOverBrowser.execute("a1");
    const visible = h.driver.pages[1]!;

    let done = false;
    const pending = run("snapshot").then((r) => {
      done = true;
      return r;
    });
    await settle();
    expect(done).toBe(false);
    expect(visible.calls).not.toContain("snapshot");

    expect(h.core.resumeBrowser.execute("a1")).toBe("ok");
    expect((await pending).ok).toBe(true);
    expect(visible.calls).toContain("snapshot");
    expect(states(h).at(-1)).toBe("active");
  });

  it("une action en cours interrompue par la prise de main est signalée à l'agent après la reprise", async () => {
    const h = createHarness();
    const { run, page } = await activeBrowser(h);
    page.elements.set("e1", {
      tag: "button",
      type: "button",
      role: "button",
      name: "Menu",
      inForm: false,
      download: false,
    });
    // Clic qui ne finit pas : fermer le navigateur invisible le fait échouer.
    page.clickGate = new Promise<void>(() => {});
    const pending = run("click", { ref: "e1" });
    await settle();
    await h.core.takeOverBrowser.execute("a1");
    let done = false;
    void pending.then(() => (done = true));
    await settle();
    expect(done).toBe(false);
    h.core.resumeBrowser.execute("a1");
    const result = await pending;
    expect(result).toMatchObject({ ok: false });
    expect(result.ok ? "" : result.message).toContain("pris la main");
  });
});

describe("ResumeBrowser : rendre la main", () => {
  it("refuse hors prise de main", async () => {
    const h = createHarness();
    expect(h.core.resumeBrowser.execute("a1")).toBe("not_taken_over");
    await activeBrowser(h);
    expect(h.core.resumeBrowser.execute("a1")).toBe("not_taken_over");
  });

  it("annonce active avec l'URL de la fenêtre visible (la page a pu changer)", async () => {
    const h = createHarness();
    await activeBrowser(h);
    await h.core.takeOverBrowser.execute("a1");
    h.driver.pages[1]!.url = "https://example.com/b";
    h.core.resumeBrowser.execute("a1");
    expect(h.publisher.ofKind("BrowserStateChanged").at(-1)).toMatchObject({
      state: "active",
      url: "https://example.com/b",
    });
  });
});

describe("fenêtre visible : fermer, arrêter, terminer", () => {
  it("fermer la fenêtre vaut « Arrêter » : stopped, l'agent en attente est libéré", async () => {
    const h = createHarness();
    const { run } = await activeBrowser(h);
    await h.core.takeOverBrowser.execute("a1");
    const pending = run("snapshot");
    await settle();
    h.driver.pages[1]!.disconnect();
    const result = await pending;
    expect(result.ok).toBe(false);
    expect(states(h).at(-1)).toBe("stopped");
    expect(h.publisher.ofKind("BrowserStateChanged").at(-1)?.message).toBe(
      "Arrêté par l'utilisateur",
    );
    expect((await run("snapshot")).ok).toBe(false);
    expect(h.driver.launches).toHaveLength(2);
  });

  it("« Arrêter » pendant la prise de main ferme la fenêtre et libère l'agent", async () => {
    const h = createHarness();
    const { run } = await activeBrowser(h);
    await h.core.takeOverBrowser.execute("a1");
    const pending = run("snapshot");
    await settle();
    await h.core.stopBrowser.execute("a1");
    expect((await pending).ok).toBe(false);
    expect(h.driver.pages[1]!.closed).toBe(true);
  });

  it("la fin de la tâche pendant la prise de main ferme la fenêtre et libère l'agent", async () => {
    const h = createHarness();
    const { run } = await activeBrowser(h);
    await h.core.takeOverBrowser.execute("a1");
    const pending = run("snapshot");
    await settle();
    h.core.interruptAgent.execute("a1");
    await settle();
    expect((await pending).ok).toBe(false);
    expect(h.driver.pages[1]!.closed).toBe(true);
  });
});

describe("flux d'images et prise de main", () => {
  it("s'arrête pendant la prise de main et repart à la reprise", async () => {
    const h = createHarness();
    await activeBrowser(h);
    h.core.watchBrowser.execute("c1", "a1", () => {});
    await settle();
    await h.core.takeOverBrowser.execute("a1");
    await settle();
    const visible = h.driver.pages[1]!;
    expect(visible.framesRunning).toBe(false);
    expect(h.driver.pages[0]!.calls).toContain("stopFrames");
    h.core.resumeBrowser.execute("a1");
    await settle();
    expect(visible.framesRunning).toBe(true);
  });
});
