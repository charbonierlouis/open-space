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

const SECRETS = `<!doctype html><html><body>
<input id="a" type="password" value="hunter2" aria-label="champ a">
<input id="b" type="text" autocomplete="current-password" value="s3cret-b" aria-label="champ b">
<input id="c" type="text" name="user_pwd" value="s3cret-c" aria-label="champ c">
<input id="d" type="text" value="visible-ok" aria-label="champ d">
<iframe srcdoc='<input type="password" value="s3cret-frame" aria-label="champ frame">'></iframe>
</body></html>`;

const SCRIPTED = `<!doctype html><html><body>
<form action="/submit" method="post"><input name="x" value="1"></form>
<div id="go" role="button" onclick="document.forms[0].submit()">Envoi par script</div>
<button id="ok" type="button" onclick="document.forms[0].requestSubmit()">Autre envoi par script</button>
<form action="/submit" method="post"><button type="submit">Envoyer vraiment</button></form>
</body></html>`;

const POPUPS = `<!doctype html><html><body>
<button id="wo" type="button" onclick="window.open('/popup')">Ouvrir une fenêtre</button>
<a href="/popup" target="_blank">Lien neuf</a>
</body></html>`;

const AREAS = `<!doctype html><html><body>
<img usemap="#m" width="200" height="100" alt="plan" src="data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==">
<map name="m"><area shape="rect" coords="0,0,200,100" alt="Zone cliquable" href="http://localhost:__PORT__/zone"></map>
<label for="s"><b>Soumettre le formulaire</b></label>
<form id="f" action="/submit" method="post"><input id="s" type="submit" value="Go"></form>
</body></html>`;

const DOWNLOAD = `<!doctype html><html><body><a href="/fichier" download>Télécharger</a></body></html>`;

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

// Premier lancement de Chromium et machines de CI partagées : 5 s ne suffisent pas.
describe.skipIf(!available)("PlaywrightBrowserDriver — Chromium réel", { timeout: 30_000 }, () => {
  let http: Server;
  let origin = "";
  const hits: string[] = [];
  const cookies: string[] = [];
  let driver: PlaywrightBrowserDriver;
  let h: SessionHarness<PlaywrightBrowserDriver>;

  beforeAll(async () => {
    http = createServer((req, res) => {
      hits.push(`${req.method} ${req.url} ${req.headers.host}`);
      cookies.push(req.headers.cookie ?? "");
      if (req.url === "/redir") {
        res.statusCode = 302;
        res.setHeader(
          "location",
          `http://localhost:${(http.address() as AddressInfo).port}/redirected`,
        );
        return res.end();
      }
      if (req.url === "/fichier") {
        res.setHeader("content-type", "application/octet-stream");
        res.setHeader("content-disposition", "attachment; filename=a.bin");
        return res.end("binaire");
      }
      res.setHeader("content-type", "text/html; charset=utf-8");
      const pages: Record<string, string> = {
        "/": PAGE,
        "/secrets": SECRETS,
        "/scripted": SCRIPTED,
        "/popups": POPUPS,
        "/areas": AREAS.replace("__PORT__", String((http.address() as AddressInfo).port)),
        "/download": DOWNLOAD,
      };
      res.end(pages[req.url ?? ""] ?? "<html><body>reçu</body></html>");
    });
    await new Promise<void>((resolve) => http.listen(0, "127.0.0.1", resolve));
    origin = `http://127.0.0.1:${(http.address() as AddressInfo).port}`;
  });
  afterAll(async () => {
    await new Promise<void>((resolve) => http.close(() => resolve()));
  });
  afterEach(async () => {
    if (!h) return;
    // Fin de tâche : le navigateur est fermé avec la session.
    h.core.interruptAgent.execute("a1");
    await vi.waitFor(() => expect(driver.openBrowsers).toBe(0), { timeout: 10_000 });
    hits.length = 0;
    cookies.length = 0;
  });

  /** Le réseau local (127.0.0.1) exige une entrée explicite de la liste (ou un accord) : C5. */
  function start(over: Parameters<typeof startBrowserTask>[1] = {}) {
    driver = new PlaywrightBrowserDriver();
    h = createHarness({ driver });
    h.tools.locator.executable = executable!;
    return startBrowserTask(h, { browser: { allowedDomains: ["127.0.0.1"] }, ...over });
  }

  /** Référence `[ref=eN]` de la ligne du snapshot qui contient `label`. */
  async function refOf(run: ReturnType<typeof start>["run"], label: string): Promise<string> {
    const snapshot = await run("snapshot");
    if (!snapshot.ok) throw new Error(snapshot.message);
    const line = snapshot.text
      .split("\n")
      .find((l) => l.includes(`"${label}"`) && l.includes("[ref="));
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
    const { run } = start();
    await run("navigate", { url: `${origin}/` });
    const ailleurs = await refOf(run, "Aller ailleurs");
    await run("click", { ref: ailleurs, element: "Aller ailleurs" });
    // Laisse à la page le temps de tenter sa navigation.
    await new Promise((resolve) => setTimeout(resolve, 500));
    expect(hits.some((x) => x.includes("chez-un-autre"))).toBe(false);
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
    // Preuve que le témoin existe bien dans la première session.
    await first.run("navigate", { url: `${origin}/` });
    expect(cookies.at(-1)).toContain("marque=1");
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
      browser: { allowedDomains: ["127.0.0.1"] },
    });
    const second = h.launcher.launches.at(-1)!;
    const run2 = (tool: string, input: unknown = {}) =>
      second.callbacks.runBrowserTool({ tool, input });
    await run2("navigate", { url: `${origin}/` });
    expect(driver.openBrowsers).toBe(2);
    const snapshot = await run2("snapshot");
    expect(snapshot.ok).toBe(true);
    // Le témoin de la première session n'a jamais atteint le serveur depuis la seconde.
    const last = cookies.length - 1;
    expect(cookies[last]).toBe("");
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

  it("window.open et target=_blank : le bridge survit, l'onglet est fermé (B1)", async () => {
    const unhandled: unknown[] = [];
    const onUnhandled = (reason: unknown) => unhandled.push(reason);
    process.on("unhandledRejection", onUnhandled);
    process.on("uncaughtException", onUnhandled);
    try {
      const { run } = start();
      await run("navigate", { url: `${origin}/popups` });
      await run("click", { ref: await refOf(run, "Ouvrir une fenêtre"), element: "w" });
      await run("click", { ref: await refOf(run, "Lien neuf"), element: "l" });
      await new Promise((resolve) => setTimeout(resolve, 800));
      expect(unhandled).toEqual([]);
      // Le navigateur répond toujours et ne garde qu'un onglet.
      expect((await run("snapshot")).ok).toBe(true);
      await vi.waitFor(() => expect(driver.openPages).toBe(1));
    } finally {
      process.off("unhandledRejection", onUnhandled);
      process.off("uncaughtException", onUnhandled);
    }
  });

  it("redirection HTTP vers un domaine hors liste : refusée, le serveur cible ne reçoit rien (B2)", async () => {
    const { run } = start();
    const result = await run("navigate", { url: `${origin}/redir` });
    expect(result).toMatchObject({ ok: false });
    expect(hits.some((x) => x.includes("/redirected"))).toBe(false);
    expect(hits.some((x) => x.includes("localhost:"))).toBe(false);
    expect(h.publisher.ofKind("PermissionRequested")).toHaveLength(0);
  });

  it("redirection vers un hôte de la liste : suivie", async () => {
    const { run } = start({ browser: { allowedDomains: ["127.0.0.1", "localhost"] } });
    expect((await run("navigate", { url: `${origin}/redir` })).ok).toBe(true);
    expect(hits.some((x) => x.startsWith("GET /redirected"))).toBe(true);
  });

  it("le snapshot masque les valeurs des champs de mot de passe, iframes comprises (C1)", async () => {
    const { run } = start();
    await run("navigate", { url: `${origin}/secrets` });
    const snapshot = await run("snapshot");
    const text = snapshot.ok ? snapshot.text : "";
    for (const secret of ["hunter2", "s3cret-b", "s3cret-c", "s3cret-frame"]) {
      expect(text, secret).not.toContain(secret);
    }
    expect(text).toContain("•••");
    expect(text).toContain("visible-ok");
  });

  it("un envoi de formulaire par script est refusé, même après un envoi approuvé (C4)", async () => {
    const { run } = start();
    await run("navigate", { url: `${origin}/scripted` });
    const result = await run("click", { ref: await refOf(run, "Envoi par script"), element: "g" });
    await new Promise((resolve) => setTimeout(resolve, 500));
    expect(hits.filter((x) => x.startsWith("POST"))).toEqual([]);
    expect(result.ok && result.text).toMatch(/envoi|formulaire|bloqu/i);

    // Un envoi approuvé part une fois ; l'envoi par script qui suit reste refusé.
    const real = run("click", { ref: await refOf(run, "Envoyer vraiment"), element: "e" });
    await vi.waitFor(() => expect(h.publisher.ofKind("PermissionRequested")).toHaveLength(1));
    h.core.respondToPermission.execute("req-1", true);
    expect(await real).toMatchObject({ ok: true });
    await vi.waitFor(() => expect(hits.filter((x) => x.startsWith("POST"))).toHaveLength(1));
    await run("navigate", { url: `${origin}/scripted` });
    await run("click", { ref: await refOf(run, "Autre envoi par script"), element: "a" });
    await new Promise((resolve) => setTimeout(resolve, 500));
    expect(hits.filter((x) => x.startsWith("POST"))).toHaveLength(1);
  });

  it("sans liste, le réseau local demande l'accord (C5)", async () => {
    driver = new PlaywrightBrowserDriver();
    h = createHarness({ driver });
    h.tools.locator.executable = executable!;
    const { run } = startBrowserTask(h, {});
    const pending = run("navigate", { url: `${origin}/` });
    // C'est ici le premier lancement de Chrome (à froid, il dépasse la seconde par défaut de
    // `waitFor` sur les runners) : l'accord n'est demandé qu'une fois la page ouverte.
    await vi.waitFor(() => expect(h.publisher.ofKind("PermissionRequested")).toHaveLength(1), {
      timeout: 10_000,
    });
    expect(h.publisher.ofKind("PermissionRequested")[0]!.decisionReason).toMatch(/domaine/i);
    expect(hits).toEqual([]);
    h.core.respondToPermission.execute("req-1", true);
    expect(await pending).toMatchObject({ ok: true });
  });

  it("un lien d'image réactive (area[href]) hors liste demande l'accord (S1)", async () => {
    const { run } = start();
    await run("navigate", { url: `${origin}/areas` });
    const click = run("click", { ref: await refOf(run, "plan"), element: "z" });
    await vi.waitFor(() => expect(h.publisher.ofKind("PermissionRequested")).toHaveLength(1));
    expect(h.publisher.ofKind("PermissionRequested")[0]!.decisionReason).toMatch(/domaine/i);
    h.core.respondToPermission.execute("req-1", false, "non");
    await click;
    expect(hits.some((x) => x.includes("/zone"))).toBe(false);
  });

  it("le texte d'un label englobé ramène au contrôle : le bouton d'envoi demande l'accord (S1)", async () => {
    const { run } = start();
    await run("navigate", { url: `${origin}/areas` });
    const snapshot = await run("snapshot");
    const line = (snapshot.ok ? snapshot.text : "")
      .split("\n")
      .find((l) => l.includes("Soumettre le formulaire"))!;
    const ref = /\[ref=([A-Za-z0-9]+)\]/.exec(line)![1]!;
    const click = run("click", { ref, element: "label" });
    await vi.waitFor(() => expect(h.publisher.ofKind("PermissionRequested")).toHaveLength(1));
    expect(h.publisher.ofKind("PermissionRequested")[0]!.decisionReason).toMatch(/formulaire/i);
    h.core.respondToPermission.execute("req-1", false, "non");
    await click;
    expect(hits.filter((x) => x.startsWith("POST"))).toEqual([]);
  });

  it("un téléchargement approuvé mais annulé est expliqué à l'agent (S7)", async () => {
    const { run } = start();
    await run("navigate", { url: `${origin}/download` });
    const click = run("click", { ref: await refOf(run, "Télécharger"), element: "t" });
    await vi.waitFor(() => expect(h.publisher.ofKind("PermissionRequested")).toHaveLength(1));
    h.core.respondToPermission.execute("req-1", true);
    const result = await click;
    expect(result.ok && result.text).toMatch(/téléchargement/i);
  });
});
