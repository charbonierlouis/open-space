import { describe, expect, it, vi } from "vitest";
import {
  FRAME_LIMITS,
  createHarness,
  settle,
  startBrowserTask,
  type SessionHarness,
} from "../testing/session-harness";

const watch = async (h: SessionHarness, watcher: string, agent = "a1") => {
  h.core.watchBrowser.execute(watcher, agent, () => {});
  await settle();
};
const unwatch = async (h: SessionHarness, watcher: string, agent = "a1") => {
  h.core.unwatchBrowser.execute(watcher, agent);
  await settle();
};
const callsOf = (h: SessionHarness, name: string) =>
  h.driver.pages.flatMap((p) => p.calls).filter((c) => c === name).length;

/** Tâche dont le navigateur est lancé et la page ouverte sur `https://example.com/a`. */
async function activeBrowser(h: SessionHarness) {
  const task = startBrowserTask(h);
  await task.run("navigate", { url: "https://example.com/a" });
  return { ...task, page: h.driver.pages[0]! };
}

describe("flux d'images : démarrage et arrêt selon les spectateurs", () => {
  it("aucune capture tant que personne ne regarde", async () => {
    const h = createHarness();
    const { page, run } = await activeBrowser(h);
    await run("snapshot");
    page.emitFrame();
    await settle();
    expect(page.calls).not.toContain("startFrames");
    expect(page.calls).not.toContain("captureFrame");
    expect(h.frames.sent).toEqual([]);
  });

  it("démarre au premier spectateur d'un navigateur déjà actif, une seule fois", async () => {
    const h = createHarness();
    const { page } = await activeBrowser(h);
    await watch(h, "c1");
    await vi.waitFor(() => expect(page.framesRunning).toBe(true));
    await watch(h, "c2");
    await watch(h, "c1");
    expect(callsOf(h, "startFrames")).toBe(1);
  });

  it("démarre au lancement du navigateur si quelqu'un regardait déjà", async () => {
    const h = createHarness();
    const { run } = startBrowserTask(h);
    await watch(h, "c1");
    expect(h.driver.pages).toHaveLength(0);
    await run("navigate", { url: "https://example.com/a" });
    await settle();
    await vi.waitFor(() => expect(h.driver.pages[0]!.framesRunning).toBe(true));
  });

  it("s'arrête au dernier spectateur, pas avant", async () => {
    const h = createHarness();
    const { page } = await activeBrowser(h);
    await watch(h, "c1");
    await watch(h, "c2");
    await unwatch(h, "c1");
    await vi.waitFor(() => expect(page.framesRunning).toBe(true));
    await unwatch(h, "c2");
    await vi.waitFor(() => expect(page.framesRunning).toBe(false));
    expect(callsOf(h, "stopFrames")).toBe(1);
  });

  it("s'arrête à la fermeture de la dernière connexion qui regarde", async () => {
    const h = createHarness();
    const { page } = await activeBrowser(h);
    await watch(h, "c1");
    h.core.releaseBrowserWatcher.execute("c1");
    await settle();
    await vi.waitFor(() => expect(page.framesRunning).toBe(false));
  });

  it("une image produite après l'arrêt n'est pas envoyée", async () => {
    const h = createHarness();
    const { page } = await activeBrowser(h);
    await watch(h, "c1");
    const emit = page.emitFrame.bind(page);
    await unwatch(h, "c1");
    const before = h.frames.sent.length;
    emit();
    expect(h.frames.sent).toHaveLength(before);
  });

  it("s'arrête à « Arrêter » et à la fin de la session, et ne repart pas", async () => {
    const h = createHarness();
    const { page } = await activeBrowser(h);
    await watch(h, "c1");
    await h.core.stopBrowser.execute("a1");
    await settle();
    await vi.waitFor(() => expect(page.framesRunning).toBe(false));

    const h2 = createHarness();
    const task = await activeBrowser(h2);
    await watch(h2, "c1");
    h2.core.interruptAgent.execute("a1");
    await settle();
    await vi.waitFor(() => expect(task.page.framesRunning).toBe(false));
    expect(task.page.closed).toBe(true);
  });

  it("un échec du démarrage est journalisé, sans casser l'agent ni les actions", async () => {
    const h = createHarness();
    h.driver.setup = (page) => {
      page.startFramesError = new Error("cdp indisponible");
    };
    const { run } = await activeBrowser(h);
    await watch(h, "c1");
    expect(h.logger.errors.join("\n")).toContain("cdp indisponible");
    expect((await run("snapshot")).ok).toBe(true);
  });
});

describe("flux d'images : envoi aux seules connexions qui regardent", () => {
  it("une nouvelle connexion reçoit tout de suite une image du navigateur actif", async () => {
    const h = createHarness();
    await activeBrowser(h);
    await watch(h, "c1");
    expect(h.frames.to("c1")).toHaveLength(1);
    expect(h.frames.to("c1")[0]).toMatchObject({
      agentId: "a1",
      taskId: "t1",
      data: "SU1BR0U=",
      width: 1280,
      height: 800,
      url: "https://example.com/a",
      timestamp: 1_000,
    });
  });

  it("une deuxième connexion reçoit aussi sa propre image, sans relancer le flux", async () => {
    const h = createHarness();
    await activeBrowser(h);
    await watch(h, "c1");
    h.clock.advance(10);
    await watch(h, "c2");
    expect(h.frames.to("c2")).toHaveLength(1);
    expect(callsOf(h, "startFrames")).toBe(1);
  });

  it("un browser.watch répété ne relance ni capture ni cadence", async () => {
    const h = createHarness();
    const { page } = await activeBrowser(h);
    await watch(h, "c1");
    for (let i = 0; i < 5; i += 1) await watch(h, "c1");
    expect(page.calls.filter((c) => c === "captureFrame")).toHaveLength(1);
    expect(h.frames.to("c1")).toHaveLength(1);
  });

  it("reconnexion rapide : la nouvelle connexion reçoit tout de suite son image", async () => {
    const h = createHarness();
    await activeBrowser(h);
    await watch(h, "c1");
    h.core.releaseBrowserWatcher.execute("c1");
    await settle();
    await watch(h, "c1");
    expect(h.frames.to("c1")).toHaveLength(2);
  });

  it("une erreur du flux est journalisée et ne bloque pas les mises à jour suivantes", async () => {
    const h = createHarness();
    const { page } = await activeBrowser(h);
    vi.spyOn(h.audience, "isWatched").mockImplementationOnce(() => {
      throw new Error("registre en panne");
    });
    await watch(h, "c1");
    expect(h.logger.errors.join("\n")).toContain("registre en panne");
    await watch(h, "c2");
    await vi.waitFor(() => expect(page.framesRunning).toBe(true));
  });

  it("sans navigateur lancé, regarder n'envoie aucune image", async () => {
    const h = createHarness();
    startBrowserTask(h);
    await watch(h, "c1");
    expect(h.frames.sent).toEqual([]);
  });

  it("n'envoie qu'aux connexions qui regardent CET agent", async () => {
    const h = createHarness();
    const { page } = await activeBrowser(h);
    await watch(h, "c1");
    await watch(h, "c2", "autre-agent");
    h.clock.advance(1_000);
    page.emitFrame();
    expect(h.frames.to("c1")).toHaveLength(2);
    expect(h.frames.to("c2")).toEqual([]);
  });

  it("seq croissant et URL affichable (sans identifiants)", async () => {
    const h = createHarness();
    const { page } = await activeBrowser(h);
    page.url = "https://user:secret@example.com/p?token=x#frag";
    await watch(h, "c1");
    for (let i = 0; i < 3; i += 1) {
      h.clock.advance(200);
      page.emitFrame();
    }
    const frames = h.frames.to("c1");
    const seqs = frames.map((f) => f.seq);
    expect(seqs).toEqual([...seqs].sort((a, b) => a - b));
    expect(new Set(seqs).size).toBe(seqs.length);
    expect(frames.length).toBe(4);
    expect(JSON.stringify(frames)).not.toContain("secret");
    expect(frames[0]!.url).toMatch(/^https:\/\/example\.com\//);
  });

  it("n'écrit ni ne diffuse aucune image : le publieur ne voit passer que des états et des actions", async () => {
    const h = createHarness();
    const { page } = await activeBrowser(h);
    await watch(h, "c1");
    page.emitFrame();
    expect(JSON.stringify(h.publisher.events)).not.toContain("SU1BR0U=");
  });
});

describe("flux d'images : cadence, taille et retard", () => {
  it("au plus 8 images par seconde et par connexion", async () => {
    const h = createHarness();
    const { page } = await activeBrowser(h);
    await watch(h, "c1");
    const start = h.frames.to("c1").length;
    for (let i = 0; i < 60; i += 1) {
      h.clock.advance(16);
      page.emitFrame();
    }
    // 960 ms de flux à 60 images/s : l'image de départ comprise, 8 au plus.
    expect(h.frames.to("c1").length - start).toBeLessThanOrEqual(8);
    expect(h.frames.to("c1").length - start).toBeGreaterThanOrEqual(6);
  });

  it("la cadence est propre à chaque connexion", async () => {
    const h = createHarness();
    const { page } = await activeBrowser(h);
    await watch(h, "c1");
    h.clock.advance(60);
    await watch(h, "c2");
    h.clock.advance(70);
    page.emitFrame();
    // c1 a reçu son image il y a 130 ms (admise), c2 il y a 70 ms (sautée).
    expect(h.frames.to("c1")).toHaveLength(2);
    expect(h.frames.to("c2")).toHaveLength(1);
  });

  it("saute une image plus grosse que FRAME_LIMITS.maxDataLength", async () => {
    const h = createHarness();
    const { page } = await activeBrowser(h);
    await watch(h, "c1");
    const before = h.frames.sent.length;
    h.clock.advance(1_000);
    page.emitFrame({ data: "A".repeat(FRAME_LIMITS.maxDataLength + 1) });
    expect(h.frames.sent).toHaveLength(before);
    h.clock.advance(1_000);
    page.emitFrame({ data: "A".repeat(FRAME_LIMITS.maxDataLength) });
    expect(h.frames.sent).toHaveLength(before + 1);
  });

  it("une image sautée parce que trop grosse ne consomme pas la cadence", async () => {
    const h = createHarness();
    const { page } = await activeBrowser(h);
    await watch(h, "c1");
    h.clock.advance(125);
    page.emitFrame({ data: "A".repeat(FRAME_LIMITS.maxDataLength + 1) });
    const before = h.frames.sent.length;
    page.emitFrame();
    expect(h.frames.sent).toHaveLength(before + 1);
  });

  it("saute (sans mettre en file) les images d'une connexion en retard", async () => {
    const h = createHarness();
    const { page } = await activeBrowser(h);
    await watch(h, "c1");
    await watch(h, "c2");
    const before1 = h.frames.to("c1").length;
    const before2 = h.frames.to("c2").length;
    h.frames.congested.add("c1");
    for (let i = 0; i < 3; i += 1) {
      h.clock.advance(200);
      page.emitFrame();
    }
    expect(h.frames.to("c1")).toHaveLength(before1);
    expect(h.frames.to("c2")).toHaveLength(before2 + 3);
    // Le retard résorbé, seules les NOUVELLES images partent : rien n'a été gardé.
    h.frames.congested.delete("c1");
    h.clock.advance(200);
    page.emitFrame();
    expect(h.frames.to("c1")).toHaveLength(before1 + 1);
  });
});
