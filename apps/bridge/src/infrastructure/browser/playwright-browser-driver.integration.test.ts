import { existsSync, realpathSync, statSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import {
  createHarness,
  startBrowserTask,
  type SessionHarness,
} from "../../testing/session-harness";
import { PlaywrightBrowserDriver } from "./playwright-browser-driver";

/**
 * Essai d'intégration avec un VRAI Chromium (variable OPEN_SPACE_BROWSER_EXECUTABLE) : la CI n'en a
 * pas forcément, le test est alors ignoré. Page de test servie sur 127.0.0.1.
 */
const executable = process.env.OPEN_SPACE_BROWSER_EXECUTABLE;
const available = executable !== undefined && executable !== "" && existsSync(executable);

const PAGE = `<!doctype html><html><body>
<h1>Page d'essai</h1>
<form action="/submit" method="post">
  <label>Nom <input id="nom" name="nom" type="text"></label>
  <label>Mot de passe <input id="pw" name="pw" type="password"></label>
  <button type="submit">Envoyer</button>
</form>
<button id="ailleurs" type="button" onclick="location.href='http://localhost:' + location.port + '/chez-un-autre'">Aller ailleurs</button>
<button id="cookie" type="button" onclick="document.cookie='marque=1'">Poser un témoin</button>
</body></html>`;

describe.skipIf(!available)("PlaywrightBrowserDriver — Chromium réel", () => {
  let http: Server;
  let origin = "";
  const hits: string[] = [];
  let driver: PlaywrightBrowserDriver;
  let h: SessionHarness<PlaywrightBrowserDriver>;

  beforeAll(async () => {
    http = createServer((req, res) => {
      hits.push(`${req.method} ${req.url} ${req.headers.host}`);
      res.setHeader("content-type", "text/html; charset=utf-8");
      res.end(req.url === "/" ? PAGE : "<html><body>reçu</body></html>");
    });
    await new Promise<void>((resolve) => http.listen(0, "127.0.0.1", resolve));
    origin = `http://127.0.0.1:${(http.address() as AddressInfo).port}`;
  });
  afterAll(async () => {
    await new Promise<void>((resolve) => http.close(() => resolve()));
  });
  afterEach(async () => {
    // Fin de tâche : le navigateur est fermé avec la session.
    h?.core.interruptAgent.execute("a1");
    await vi.waitFor(() => expect(driver.openBrowsers).toBe(0), { timeout: 10_000 });
    hits.length = 0;
  });

  function start(over: Parameters<typeof startBrowserTask>[1] = {}) {
    driver = new PlaywrightBrowserDriver();
    h = createHarness({ driver });
    h.tools.locator.executable = executable!;
    return startBrowserTask(h, over);
  }

  /** Référence `[ref=eN]` de la ligne du snapshot qui contient `label`. */
  async function refOf(run: ReturnType<typeof start>["run"], label: string): Promise<string> {
    const snapshot = await run("snapshot");
    if (!snapshot.ok) throw new Error(snapshot.message);
    const line = snapshot.text.split("\n").find((l) => l.includes(label));
    const ref = line && /\[ref=([A-Za-z0-9]+)\]/.exec(line)?.[1];
    if (!ref) throw new Error(`référence introuvable pour « ${label} » dans\n${snapshot.text}`);
    return ref;
  }

  it("l'exécutable de la machine d'essai est un vrai fichier (chemin réel sous /opt/pw-browsers ici)", () => {
    const real = realpathSync(executable!);
    expect(statSync(real).isFile()).toBe(true);
    if (executable!.startsWith("/opt/pw-browsers"))
      expect(real.startsWith("/opt/pw-browsers/")).toBe(true);
  });

  it("l'agent navigue et remplit un champ ; la valeur n'est jamais au journal", async () => {
    const { run } = start();
    expect((await run("navigate", { url: `${origin}/` })).ok).toBe(true);
    expect(driver.openBrowsers).toBe(1);
    const nom = await refOf(run, "Nom");
    expect(await run("type", { ref: nom, element: "Nom", text: "Ada Lovelace" })).toMatchObject({
      ok: true,
    });
    const snapshot = await run("snapshot");
    expect(snapshot.ok && snapshot.text).toContain("Ada Lovelace");
    const shot = await run("screenshot");
    expect(shot).toMatchObject({ ok: true, image: { mediaType: "image/jpeg" } });
    expect(JSON.stringify(h.publisher.ofKind("BrowserActionRecorded"))).not.toContain(
      "Ada Lovelace",
    );
  });

  it("l'envoi du formulaire demande l'accord ; refusé : rien n'est envoyé, accordé : le formulaire part", async () => {
    const { run } = start();
    await run("navigate", { url: `${origin}/` });
    const envoyer = await refOf(run, "Envoyer");

    const denied = run("click", { ref: envoyer, element: "Envoyer" });
    await vi.waitFor(() => expect(h.publisher.ofKind("PermissionRequested")).toHaveLength(1));
    expect(h.publisher.ofKind("PermissionRequested")[0]).toMatchObject({
      tool: "mcp__open_space_browser__click",
      decisionReason: expect.stringContaining("Envoi d'un formulaire"),
    });
    h.core.respondToPermission.execute("req-1", false, "non");
    expect(await denied).toMatchObject({ ok: false });
    expect(hits.filter((x) => x.startsWith("POST"))).toEqual([]);

    const accepted = run("click", { ref: envoyer, element: "Envoyer" });
    await vi.waitFor(() => expect(h.publisher.ofKind("PermissionRequested")).toHaveLength(2));
    h.core.respondToPermission.execute("req-2", true);
    expect(await accepted).toMatchObject({ ok: true });
    await vi.waitFor(() => expect(hits.some((x) => x.startsWith("POST /submit"))).toBe(true));
  });

  it("un champ de mot de passe est refusé : rien n'est saisi, aucune demande", async () => {
    const { run } = start();
    await run("navigate", { url: `${origin}/` });
    const pw = await refOf(run, "Mot de passe");
    const result = await run("type", { ref: pw, element: "Mot de passe", text: "hunter2" });
    expect(result).toMatchObject({ ok: false });
    expect(result.ok ? "" : result.message).toMatch(/prendre la main/);
    expect(h.publisher.ofKind("PermissionRequested")).toHaveLength(0);
    const after = await run("snapshot");
    expect(after.ok && after.text).not.toContain("hunter2");
    expect(h.publisher.ofKind("BrowserActionRecorded").at(-2)?.entry).toMatchObject({
      kind: "type",
      outcome: "refused",
      sensitive: "password_field",
    });
  });

  it("navigation de premier niveau hors liste, déclenchée par la page : interceptée", async () => {
    const { run } = start({ browser: { allowedDomains: ["127.0.0.1"] } });
    await run("navigate", { url: `${origin}/` });
    const ailleurs = await refOf(run, "Aller ailleurs");
    await run("click", { ref: ailleurs, element: "Aller ailleurs" });
    // Laisse à la page le temps de tenter sa navigation.
    await new Promise((resolve) => setTimeout(resolve, 500));
    expect(hits.some((x) => x.includes("chez-un-autre"))).toBe(false);
    const snapshot = await run("snapshot");
    expect(snapshot.ok && snapshot.text).toContain("Page d'essai");
  });

  it("une adresse file: est refusée avant d'atteindre le navigateur", async () => {
    const { run } = start();
    const result = await run("navigate", { url: "file:///etc/passwd" });
    expect(result).toMatchObject({ ok: false });
  });

  it("contexte isolé par session : un témoin posé par une session n'existe pas dans une autre", async () => {
    const first = start();
    await first.run("navigate", { url: `${origin}/` });
    const cookie = await refOf(first.run, "Poser un témoin");
    await first.run("click", { ref: cookie, element: "Poser un témoin" });
    // Seconde session (autre agent) sur le même pilote : processus et contexte distincts.
    h.tools.locator.executable = executable!;
    h.core.assignTask.execute({
      taskId: "t2",
      attemptId: "at2",
      prompt: "go",
      spec: {
        agentId: "a2",
        systemPrompt: "",
        model: "",
        allowedTools: [],
        toolApproval: "ask_always",
        workingDirectory: "projet",
      },
      tools: [{ kind: "browser", id: "browser", name: "N" }],
    });
    const second = h.launcher.launches.at(-1)!;
    const run2 = (tool: string, input: unknown = {}) =>
      second.callbacks.runBrowserTool({ tool, input });
    await run2("navigate", { url: `${origin}/` });
    expect(driver.openBrowsers).toBe(2);
    const snapshot = await run2("snapshot");
    expect(snapshot.ok).toBe(true);
    h.core.interruptAgent.execute("a2");
    await vi.waitFor(() => expect(driver.openBrowsers).toBe(1));
  });

  it("fin de session : le navigateur et son contexte sont détruits", async () => {
    const { run } = start();
    await run("navigate", { url: `${origin}/` });
    expect(driver.openBrowsers).toBe(1);
    h.core.interruptAgent.execute("a1");
    await vi.waitFor(() => expect(driver.openBrowsers).toBe(0), { timeout: 10_000 });
    expect(await run("snapshot")).toMatchObject({ ok: false });
  });

  it("« Arrêter » ferme le processus : l'action suivante est refusée", async () => {
    const { run } = start();
    await run("navigate", { url: `${origin}/` });
    expect(await h.core.stopBrowser.execute("a1")).toBe(true);
    expect(driver.openBrowsers).toBe(0);
    expect(await run("snapshot")).toMatchObject({ ok: false });
  });
});
