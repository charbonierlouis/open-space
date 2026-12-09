import { existsSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import {
  MAX_BROWSER_FRAME_DATA_LENGTH,
  MAX_BROWSER_FRAME_HEIGHT,
  MAX_BROWSER_FRAME_WIDTH,
  MAX_BROWSER_FRAMES_PER_SECOND,
} from "@open-space/shared/contracts";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import {
  createHarness,
  startBrowserTask,
  type SessionHarness,
} from "../../testing/session-harness";
import { PlaywrightBrowserDriver } from "./playwright-browser-driver";

/**
 * Essai d'intégration avec un VRAI Chromium (OPEN_SPACE_BROWSER_EXECUTABLE) : ignoré sans exécutable.
 * Flux d'images (#170) sur une page locale (127.0.0.1) qui change en permanence ; prise de main
 * (fenêtre visible : exige un affichage, `DISPLAY`, par exemple sous `xvfb-run`).
 */
const executable = process.env.OPEN_SPACE_BROWSER_EXECUTABLE;
const available = executable !== undefined && executable !== "" && existsSync(executable);
const hasDisplay = (process.env.DISPLAY ?? "") !== "" || (process.env.WAYLAND_DISPLAY ?? "") !== "";

const STATIC = `<!doctype html><html><body><h1>Page fixe</h1>
<button id="cookie" type="button" onclick="document.cookie='marque=1'">Poser un témoin</button></body></html>`;
const ANIMATED = `<!doctype html><html><body style="margin:0"><div id="b" style="width:100vw;height:100vh"></div>
<script>let i = 0; setInterval(() => { document.getElementById("b").style.background = "hsl(" + ((i++ * 25) % 360) + ",80%,50%)"; }, 20);</script></body></html>`;

/** Page de la fenêtre ouverte par la prise de main (unique navigateur encore ouvert). */
const visiblePageOf = (driver: PlaywrightBrowserDriver) => {
  const [browser] = (
    driver as unknown as {
      open: Set<{
        contexts(): Array<{
          pages(): Array<{
            url(): string;
            close(): Promise<void>;
            goto(url: string): Promise<unknown>;
          }>;
        }>;
      }>;
    }
  ).open;
  return browser!.contexts()[0]!.pages()[0]!;
};

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe.skipIf(!available)("flux d'images — Chromium réel", { timeout: 40_000 }, () => {
  let http: Server;
  let origin = "";
  const cookies: string[] = [];
  let driver: PlaywrightBrowserDriver;
  let h: SessionHarness<PlaywrightBrowserDriver>;

  beforeAll(async () => {
    http = createServer((req, res) => {
      cookies.push(req.headers.cookie ?? "");
      res.setHeader("content-type", "text/html; charset=utf-8");
      res.end(req.url === "/anim" ? ANIMATED : STATIC);
    });
    await new Promise<void>((resolve) => http.listen(0, "127.0.0.1", resolve));
    origin = `http://127.0.0.1:${(http.address() as AddressInfo).port}`;
  });
  afterAll(async () => {
    await new Promise<void>((resolve) => http.close(() => resolve()));
  });
  afterEach(async () => {
    h.core.interruptAgent.execute("a1");
    await vi.waitFor(() => expect(driver.openBrowsers).toBe(0), { timeout: 10_000 });
    cookies.length = 0;
  });

  const visiblePage = () => visiblePageOf(driver);

  function start() {
    driver = new PlaywrightBrowserDriver();
    h = createHarness({ driver });
    // Horloge réelle pour la cadence : l'horloge de test n'avance pas.
    vi.spyOn(h.clock, "now").mockImplementation(() => Date.now());
    h.tools.locator.executable = executable!;
    return startBrowserTask(h, { browser: { allowedDomains: ["127.0.0.1"] } });
  }
  const watch = (watcher = "c1") => h.core.watchBrowser.execute(watcher, "a1", () => {});

  it("des images JPEG arrivent pour une page locale, dans les bornes, et plus rien après unwatch", async () => {
    const { run } = start();
    await run("navigate", { url: `${origin}/anim` });
    expect(h.frames.sent).toEqual([]);

    watch();
    await vi.waitFor(() => expect(h.frames.to("c1").length).toBeGreaterThan(3), {
      timeout: 10_000,
    });
    const frames = h.frames.to("c1");
    for (const frame of frames) {
      expect(frame.data.startsWith("/9j/")).toBe(true); // signature JPEG en base64
      expect(frame.data.length).toBeLessThanOrEqual(MAX_BROWSER_FRAME_DATA_LENGTH);
      expect(frame.width).toBeLessThanOrEqual(MAX_BROWSER_FRAME_WIDTH);
      expect(frame.height).toBeLessThanOrEqual(MAX_BROWSER_FRAME_HEIGHT);
      expect(frame.url).toBe(`${origin}/anim`);
    }
    const seqs = frames.map((f) => f.seq);
    expect(seqs).toEqual([...seqs].sort((a, b) => a - b));

    // Cadence : sur 2 s pleines, au plus 8 images par seconde (marge d'une image aux bornes).
    const t0 = h.frames.sent.length;
    await sleep(2_000);
    expect(h.frames.sent.length - t0).toBeLessThanOrEqual(2 * MAX_BROWSER_FRAMES_PER_SECOND + 1);

    h.core.unwatchBrowser.execute("c1", "a1");
    await sleep(300);
    const after = h.frames.sent.length;
    await sleep(700);
    expect(h.frames.sent.length).toBe(after);
  });

  it("une page qui ne change pas : l'image arrive quand même, aussi pour une 2e connexion", async () => {
    const { run } = start();
    await run("navigate", { url: `${origin}/` });
    watch("c1");
    await vi.waitFor(() => expect(h.frames.to("c1").length).toBeGreaterThanOrEqual(1), {
      timeout: 10_000,
    });
    await sleep(400);
    watch("c2");
    await vi.waitFor(() => expect(h.frames.to("c2").length).toBeGreaterThanOrEqual(1), {
      timeout: 5_000,
    });
  });

  it("aucune image sans spectateur", async () => {
    const { run } = start();
    await run("navigate", { url: `${origin}/anim` });
    await sleep(800);
    expect(h.frames.sent).toEqual([]);
  });

  it("le navigateur invisible fermé de l'extérieur (page fermée) : état idle, sans attendre la déconnexion", async () => {
    const { run } = start();
    await run("navigate", { url: `${origin}/` });
    const [browser] = (
      driver as unknown as {
        open: Set<{ contexts(): Array<{ pages(): Array<{ close(): Promise<void> }> }> }>;
      }
    ).open;
    await browser!.contexts()[0]!.pages()[0]!.close();
    await vi.waitFor(() =>
      expect(h.publisher.ofKind("BrowserStateChanged").at(-1)?.state).toBe("idle"),
    );
  });

  describe.skipIf(!hasDisplay)("prise de main (fenêtre visible)", () => {
    it("rouvre la page avec ses cookies, l'agent attend puis reprend ; fermer la fenêtre arrête", async () => {
      const { run } = start();
      await run("navigate", { url: `${origin}/` });
      const snapshot = await run("snapshot");
      const ref = /"Poser un témoin" \[ref=([A-Za-z0-9]+)\]/.exec(
        snapshot.ok ? snapshot.text : "",
      )![1]!;
      await run("click", { ref });

      expect(await h.core.takeOverBrowser.execute("a1")).toBe("ok");
      expect(h.publisher.ofKind("BrowserStateChanged").at(-1)).toMatchObject({
        state: "taken_over",
        url: `${origin}/`,
      });
      // La page a été rouverte avec l'état : le témoin accompagne la requête de la fenêtre visible.
      expect(cookies.at(-1)).toContain("marque=1");
      expect(driver.openBrowsers).toBe(1);

      const waiting = run("snapshot");
      await sleep(300);
      expect(h.publisher.ofKind("BrowserActionRecorded").at(-1)?.entry.kind).toBe("click");
      expect(h.core.resumeBrowser.execute("a1")).toBe("ok");
      expect(await waiting).toMatchObject({ ok: true });

      // L'utilisateur est aux commandes : une navigation hors liste (autre hôte) aboutit dans sa fenêtre ;
      // à la reprise, les règles de l'agent reviennent (la même navigation est refusée).
      expect(await h.core.takeOverBrowser.execute("a1")).toBe("ok");
      const visible = visiblePage();
      await visible.goto(`http://localhost:${new URL(origin).port}/ailleurs`);
      expect(visible.url()).toContain("localhost");
      h.core.resumeBrowser.execute("a1");
      await expect(
        visible.goto(`http://localhost:${new URL(origin).port}/encore`),
      ).rejects.toThrow();

      // Fermer la fenêtre vaut « Arrêter ».
      expect(await h.core.takeOverBrowser.execute("a1")).toBe("ok");
      // Fermer la page de la fenêtre (le bouton de la fenêtre), pas le processus.
      await visiblePage().close();
      await vi.waitFor(() =>
        expect(h.publisher.ofKind("BrowserStateChanged").at(-1)?.state).toBe("stopped"),
      );
    });
  });
});
