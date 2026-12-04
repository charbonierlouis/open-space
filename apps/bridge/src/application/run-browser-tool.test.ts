import { PERMISSION_TIMEOUT_MS } from "@open-space/shared/domain";
import { describe, expect, it, vi } from "vitest";
import type { ElementFacts } from "../domain/browser/element-facts";
import {
  BROWSER_EXECUTABLE,
  assignCommand,
  createHarness,
  startBrowserTask,
  type SessionHarness,
} from "../testing/session-harness";
import type { FakePage } from "../testing/fake-browser-ports";
import { MAX_SNAPSHOT_LENGTH } from "./run-browser-tool";

const TOOL = "mcp__open_space_browser__";

const button = (over: Partial<ElementFacts> = {}): ElementFacts => ({
  tag: "button",
  type: "button",
  role: "button",
  name: "Menu",
  inForm: false,
  download: false,
  ...over,
});
const submit = (name = "Envoyer"): ElementFacts => button({ type: "submit", inForm: true, name });

function setup(
  elements: Record<string, ElementFacts> = {},
  over: Parameters<typeof assignCommand>[0] = {},
) {
  const h = createHarness();
  h.driver.setup = (page) => {
    for (const [ref, facts] of Object.entries(elements)) page.elements.set(ref, facts);
  };
  const task = startBrowserTask(h, over);
  return { h, ...task };
}

const entries = (h: SessionHarness) =>
  h.publisher.ofKind("BrowserActionRecorded").map((e) => e.entry);
const states = (h: SessionHarness) => h.publisher.ofKind("BrowserStateChanged").map((e) => e.state);
const lastPage = (h: SessionHarness): FakePage => h.driver.pages.at(-1)!;
/** Laisse les promesses déjà prêtes s'enchaîner (aucune minuterie). */
const flush = async (): Promise<void> => {
  for (let i = 0; i < 20; i += 1) await Promise.resolve();
};

describe("RunBrowserTool — lancement", () => {
  it("ne lance rien à l'affectation de la tâche, seulement au premier usage", async () => {
    const { h, run } = setup();
    expect(h.driver.launches).toHaveLength(0);
    expect(states(h)).toEqual([]);
    await run("snapshot");
    expect(h.driver.launches).toEqual([{ executable: BROWSER_EXECUTABLE }]);
    expect(states(h)).toEqual(["starting", "active"]);
    await run("snapshot");
    expect(h.driver.launches).toHaveLength(1);
  });

  it("deux premiers appels simultanés : un seul lancement", async () => {
    const { h, run } = setup();
    await Promise.all([run("snapshot"), run("screenshot")]);
    expect(h.driver.launches).toHaveLength(1);
  });

  it("transmet les domaines autorisés de la politique au pilote", async () => {
    const { h, run } = setup({}, { browser: { allowedDomains: ["example.com"] } });
    await run("snapshot");
    expect(h.driver.launches[0]).toEqual({
      executable: BROWSER_EXECUTABLE,
      allowedDomains: ["example.com"],
    });
  });

  it("échec du lancement : outil en erreur, entrée failed, état revenu à idle avec un message, nouvel essai possible", async () => {
    const { h, run } = setup();
    h.driver.launchError = new Error("exec /secret/path: ENOENT");
    const result = await run("snapshot");
    expect(result.ok).toBe(false);
    expect(entries(h)).toEqual([expect.objectContaining({ kind: "snapshot", outcome: "failed" })]);
    const events = h.publisher.ofKind("BrowserStateChanged");
    expect(events.map((e) => e.state)).toEqual(["starting", "idle"]);
    expect(events[1]!.message).toMatch(/pas pu démarrer/);
    // Ni le chemin ni la cause brute ne sont diffusés ; la cause est journalisée.
    expect(JSON.stringify(events)).not.toContain("secret");
    expect(JSON.stringify(entries(h))).not.toContain("secret");
    expect(h.logger.errors.length).toBeGreaterThan(0);

    h.driver.launchError = undefined;
    expect((await run("snapshot")).ok).toBe(true);
    expect(h.driver.launches).toHaveLength(2);
  });

  it("un outil du navigateur appelé sans outil browser relié : refusé, rien n'est lancé", async () => {
    const h = createHarness();
    h.core.assignTask.execute(assignCommand());
    const result = await h.launcher.launches[0]!.callbacks.runBrowserTool({
      tool: "snapshot",
      input: {},
    });
    expect(result).toMatchObject({ ok: false });
    expect(h.driver.launches).toHaveLength(0);
    expect(h.launcher.launches[0]!.request.browser).toBe(false);
  });
});

describe("RunBrowserTool — actions ordinaires", () => {
  it("navigate : ouvre l'URL, journalise l'URL affichable (sans identifiants ni secret)", async () => {
    const { h, run } = setup();
    const result = await run("navigate", { url: "https://u:pw@example.com/p?token=abc&q=1#frag" });
    expect(result.ok).toBe(true);
    expect(lastPage(h).calls).toEqual(["navigate https://u:pw@example.com/p?token=abc&q=1#frag"]);
    expect(entries(h)).toEqual([
      {
        actionId: expect.any(String),
        kind: "navigate",
        url: "https://example.com/p?token=•••&q=1",
        outcome: "done",
        timestamp: 1_000,
      },
    ]);
    expect(JSON.stringify(h.publisher.events)).not.toContain("pw@");
    expect(JSON.stringify(h.publisher.events)).not.toContain("abc");
  });

  it("snapshot : renvoie l'arbre d'accessibilité, borné", async () => {
    const { h, run } = setup();
    lastPageSetup(h, "x".repeat(MAX_SNAPSHOT_LENGTH + 500));
    const result = await run("snapshot");
    expect(result).toMatchObject({ ok: true });
    if (!result.ok) return;
    expect(result.text.length).toBeLessThan(MAX_SNAPSHOT_LENGTH + 200);
    expect(result.text).toMatch(/tronqu/i);
    expect(entries(h)[0]).toMatchObject({ kind: "snapshot", outcome: "done" });
  });

  it("snapshot court : renvoyé tel quel", async () => {
    const { run } = setup();
    expect(await run("snapshot")).toEqual({ ok: true, text: '- heading "Titre" [ref=e1]' });
  });

  it("screenshot : renvoie l'image à l'agent", async () => {
    const { h, run } = setup();
    const result = await run("screenshot");
    expect(result).toMatchObject({ ok: true, image: { data: "AAAA", mediaType: "image/jpeg" } });
    expect(entries(h)[0]).toMatchObject({ kind: "screenshot", outcome: "done" });
  });

  it("screenshot trop volumineux : refusé sans renvoyer l'image", async () => {
    const { h, run } = setup();
    h.driver.setup = (page) => {
      page.screenshotData = { data: "A".repeat(2_000_000), mediaType: "image/jpeg" };
    };
    const result = await run("screenshot");
    expect(result).toMatchObject({ ok: false });
    expect(entries(h)[0]).toMatchObject({ kind: "screenshot", outcome: "failed" });
  });

  it("click ordinaire : vérifie l'élément puis clique ; cible lisible au journal", async () => {
    const { h, run } = setup({ e1: button({ name: "Menu" }) });
    const result = await run("click", { ref: "e1", element: "Le menu" });
    expect(result.ok).toBe(true);
    expect(lastPage(h).calls).toEqual(["inspect e1", "click e1"]);
    expect(entries(h)).toEqual([
      expect.objectContaining({ kind: "click", outcome: "done", target: "button « Menu »" }),
    ]);
    // Aucune demande à l'utilisateur pour une action ordinaire.
    expect(h.publisher.ofKind("PermissionRequested")).toHaveLength(0);
  });

  it("click sur une référence introuvable : échec expliqué à l'agent", async () => {
    const { h, run } = setup();
    const result = await run("click", { ref: "e9" });
    expect(result).toMatchObject({ ok: false });
    expect(result.ok ? "" : result.message).toMatch(/introuvable/);
    expect(entries(h)[0]).toMatchObject({ kind: "click", outcome: "failed" });
    expect(lastPage(h).calls).toEqual(["inspect e9"]);
  });

  it("échec de l'action : outcome failed, message générique au journal (jamais le contenu de la page)", async () => {
    const { h, run } = setup({ e1: button() });
    await run("snapshot");
    lastPage(h).failWith = new Error(
      "Timeout 30000ms exceeded.\n  - waiting for getByText('MOT DE PASSE DE LA PAGE')",
    );
    const result = await run("click", { ref: "e1" });
    expect(result).toMatchObject({ ok: false });
    const entry = entries(h).at(-1)!;
    expect(entry).toMatchObject({ kind: "click", outcome: "failed" });
    expect(JSON.stringify(entry)).not.toContain("MOT DE PASSE");
  });

  it("entrée invalide : erreur à l'agent, ni lancement ni entrée de journal", async () => {
    const { h, run } = setup();
    expect(await run("navigate", { url: 3 })).toMatchObject({ ok: false });
    expect(await run("click", {})).toMatchObject({ ok: false });
    expect(await run("eval", { code: "1" })).toMatchObject({ ok: false });
    expect(h.driver.launches).toHaveLength(0);
    expect(entries(h)).toEqual([]);
  });
});

function lastPageSetup(h: SessionHarness, snapshot: string): void {
  h.driver.setup = (page) => {
    page.snapshotText = snapshot;
  };
}

describe("RunBrowserTool — saisie : jamais la valeur au journal", () => {
  it("type : la page reçoit le texte, le journal seulement sa longueur", async () => {
    const { h, run } = setup({
      e2: {
        tag: "input",
        type: "text",
        role: "textbox",
        name: "Recherche",
        inForm: false,
        download: false,
      },
    });
    const secret = "mon-secret-très-privé";
    const result = await run("type", {
      ref: "e2",
      element: "Recherche",
      text: secret,
      submit: false,
    });
    expect(result.ok).toBe(true);
    expect(lastPage(h).typed).toEqual([secret]);
    expect(entries(h)).toEqual([
      expect.objectContaining({ kind: "type", outcome: "done", typedLength: secret.length }),
    ]);
    // Ni le journal, ni les états, ni les résultats d'outil ne contiennent la valeur.
    expect(JSON.stringify(h.publisher.events)).not.toContain(secret);
    expect(JSON.stringify(result)).not.toContain(secret);
  });

  it("type avec submit hors formulaire : exécuté sans demande", async () => {
    const { h, run } = setup({
      e2: {
        tag: "input",
        type: "search",
        role: "searchbox",
        name: "Q",
        inForm: false,
        download: false,
      },
    });
    await run("type", { ref: "e2", text: "chat", submit: true });
    expect(lastPage(h).calls).toContain("type e2 (4) submit");
    expect(h.publisher.ofKind("PermissionRequested")).toHaveLength(0);
  });
});

describe("RunBrowserTool — refus directs (prendre la main)", () => {
  const password: ElementFacts = {
    tag: "input",
    type: "password",
    role: "textbox",
    name: "Mot de passe",
    inForm: true,
    download: false,
  };

  it("champ de mot de passe : refusé, rien n'est saisi, aucune demande", async () => {
    const { h, run } = setup({ e5: password });
    const result = await run("type", { ref: "e5", text: "hunter2" });
    expect(result).toMatchObject({ ok: false });
    expect(result.ok ? "" : result.message).toMatch(/prendre la main/);
    expect(lastPage(h).typed).toEqual([]);
    expect(h.publisher.ofKind("PermissionRequested")).toHaveLength(0);
    expect(entries(h)).toEqual([
      expect.objectContaining({
        kind: "type",
        outcome: "refused",
        sensitive: "password_field",
        message: expect.stringContaining("mot de passe"),
      }),
    ]);
    expect(entries(h)[0]).not.toHaveProperty("typedLength");
    expect(JSON.stringify(h.publisher.events)).not.toContain("hunter2");
  });

  it("adresse hors http(s) : refusée, jamais ouverte, URL réduite au schéma", async () => {
    const { h, run } = setup();
    const result = await run("navigate", { url: "file:///etc/passwd" });
    expect(result).toMatchObject({ ok: false });
    expect(lastPage(h).calls).toEqual([]);
    expect(entries(h)).toEqual([
      expect.objectContaining({
        kind: "navigate",
        outcome: "refused",
        sensitive: "blocked_url",
        url: "file:…",
      }),
    ]);
  });

  it("envoi de fichier : refusé", async () => {
    const { h, run } = setup({
      e7: {
        tag: "input",
        type: "file",
        role: "button",
        name: "Joindre",
        inForm: true,
        download: false,
      },
    });
    expect(await run("click", { ref: "e7" })).toMatchObject({ ok: false });
    expect(entries(h)[0]).toMatchObject({ outcome: "refused", sensitive: "file_upload" });
    expect(lastPage(h).calls).toEqual(["inspect e7"]);
  });
});

describe("RunBrowserTool — actions sensibles (demande d'accord)", () => {
  it("envoi de formulaire : entrée awaiting_permission avec le requestId, demande au bureau de permissions, puis entrée finale de même actionId", async () => {
    const { h, run } = setup({ e1: submit("Envoyer") });
    const input = { ref: "e1", element: "Bouton Envoyer" };
    const pending = run("click", input);
    await vi.waitFor(() => expect(h.publisher.ofKind("PermissionRequested")).toHaveLength(1));

    const request = h.publisher.ofKind("PermissionRequested")[0]!;
    expect(request).toMatchObject({
      requestId: "req-1",
      agentId: "a1",
      taskId: "t1",
      tool: `${TOOL}click`,
      input,
    });
    expect(request.decisionReason).toContain("Envoi d'un formulaire");
    expect(request.decisionReason).toContain("about:blank");
    expect(lastPage(h).calls).toEqual(["inspect e1"]);
    expect(entries(h)).toEqual([
      expect.objectContaining({
        kind: "click",
        outcome: "awaiting_permission",
        sensitive: "form_submit",
        requestId: "req-1",
        target: "button « Envoyer »",
      }),
    ]);

    expect(h.core.respondToPermission.execute("req-1", true)).toBe(true);
    expect(await pending).toMatchObject({ ok: true });
    expect(lastPage(h).calls).toEqual(["inspect e1", "inspect e1", "allowSubmission", "click e1"]);
    const all = entries(h);
    expect(all).toHaveLength(2);
    expect(all[1]).toMatchObject({
      actionId: all[0]!.actionId,
      outcome: "done",
      sensitive: "form_submit",
      requestId: "req-1",
    });
  });

  it("refus de l'utilisateur : denied, rien n'est cliqué, sa raison revient à l'agent", async () => {
    const { h, run } = setup({ e1: submit() });
    const pending = run("click", { ref: "e1" });
    await vi.waitFor(() => expect(h.publisher.ofKind("PermissionRequested")).toHaveLength(1));
    h.core.respondToPermission.execute("req-1", false, "pas maintenant");
    const result = await pending;
    expect(result).toMatchObject({ ok: false });
    expect(result.ok ? "" : result.message).toContain("pas maintenant");
    expect(lastPage(h).calls).not.toContain("click e1");
    expect(entries(h).at(-1)).toMatchObject({ outcome: "denied", sensitive: "form_submit" });
  });

  it("délai dépassé : denied", async () => {
    const { h, run } = setup({ e1: submit() });
    const pending = run("click", { ref: "e1" });
    await vi.waitFor(() => expect(h.publisher.ofKind("PermissionRequested")).toHaveLength(1));
    expect(h.scheduler.pendingDelays).toContain(PERMISSION_TIMEOUT_MS);
    h.scheduler.fireAll();
    expect(await pending).toMatchObject({ ok: false });
    expect(entries(h).at(-1)).toMatchObject({ outcome: "denied" });
  });

  it("revérifie les faits après l'accord : élément changé, refus", async () => {
    const { h, run } = setup({ e1: submit("Envoyer") });
    const pending = run("click", { ref: "e1" });
    await vi.waitFor(() => expect(h.publisher.ofKind("PermissionRequested")).toHaveLength(1));
    // Pendant l'attente, la page remplace le bouton par un bouton de paiement.
    lastPage(h).elements.set("e1", submit("Payer 500 €"));
    h.core.respondToPermission.execute("req-1", true);
    const result = await pending;
    expect(result).toMatchObject({ ok: false });
    expect(result.ok ? "" : result.message).toMatch(/changé/);
    expect(lastPage(h).calls).not.toContain("click e1");
    expect(entries(h).at(-1)).toMatchObject({ outcome: "refused", sensitive: "form_submit" });
  });

  it("revérifie aussi la page : navigation pendant l'attente, refus", async () => {
    const { h, run } = setup({ e1: submit() });
    const pending = run("click", { ref: "e1" });
    await vi.waitFor(() => expect(h.publisher.ofKind("PermissionRequested")).toHaveLength(1));
    lastPage(h).url = "https://autre.test/";
    h.core.respondToPermission.execute("req-1", true);
    expect(await pending).toMatchObject({ ok: false });
    expect(lastPage(h).calls).not.toContain("click e1");
  });

  it("élément disparu pendant l'attente : refus", async () => {
    const { h, run } = setup({ e1: submit() });
    const pending = run("click", { ref: "e1" });
    await vi.waitFor(() => expect(h.publisher.ofKind("PermissionRequested")).toHaveLength(1));
    lastPage(h).elements.delete("e1");
    h.core.respondToPermission.execute("req-1", true);
    expect(await pending).toMatchObject({ ok: false });
    expect(lastPage(h).calls).not.toContain("click e1");
  });

  it("bouton de paiement : demande avec la raison « purchase »", async () => {
    const { h, run } = setup({ e1: button({ name: "Passer la commande" }) });
    void run("click", { ref: "e1" });
    await vi.waitFor(() => expect(h.publisher.ofKind("PermissionRequested")).toHaveLength(1));
    expect(entries(h)[0]).toMatchObject({ sensitive: "purchase", outcome: "awaiting_permission" });
  });

  it("téléchargement : demande avec la raison « download »", async () => {
    const { h, run } = setup({
      e1: {
        tag: "a",
        role: "link",
        name: "Rapport",
        href: "https://example.com/r.pdf",
        inForm: false,
        download: true,
      },
    });
    void run("click", { ref: "e1" });
    await vi.waitFor(() => expect(h.publisher.ofKind("PermissionRequested")).toHaveLength(1));
    expect(entries(h)[0]).toMatchObject({ sensitive: "download" });
  });

  it("Entrée dans un champ de formulaire : demande avec la raison « form_submit », saisie après accord", async () => {
    const { h, run } = setup({
      e2: {
        tag: "input",
        type: "text",
        role: "textbox",
        name: "Nom",
        inForm: true,
        download: false,
      },
    });
    const pending = run("type", { ref: "e2", text: "Ada", submit: true });
    await vi.waitFor(() => expect(h.publisher.ofKind("PermissionRequested")).toHaveLength(1));
    expect(lastPage(h).typed).toEqual([]);
    h.core.respondToPermission.execute("req-1", true);
    await pending;
    expect(lastPage(h).typed).toEqual(["Ada"]);
    expect(entries(h).at(-1)).toMatchObject({ typedLength: 3, outcome: "done" });
    // La valeur saisie figure dans l'entrée de l'outil de la demande (l'utilisateur voit ce qu'il approuve)…
    expect(h.publisher.ofKind("PermissionRequested")[0]!.input).toMatchObject({ text: "Ada" });
    // … mais jamais dans le journal.
    expect(JSON.stringify(entries(h))).not.toContain("Ada");
  });
});

describe("RunBrowserTool — domaines autorisés", () => {
  const policy = { browser: { allowedDomains: ["example.com"] } };

  it("navigation dans la liste (sous-domaine compris) : sans demande", async () => {
    const { h, run } = setup({}, policy);
    expect((await run("navigate", { url: "https://shop.example.com/" })).ok).toBe(true);
    expect(h.publisher.ofKind("PermissionRequested")).toHaveLength(0);
  });

  it("navigation hors liste : demande d'accord (domain_not_allowed), puis navigation après accord", async () => {
    const { h, run } = setup({}, policy);
    const pending = run("navigate", { url: "https://autre.test/x" });
    await vi.waitFor(() => expect(h.publisher.ofKind("PermissionRequested")).toHaveLength(1));
    expect(entries(h)[0]).toMatchObject({
      kind: "navigate",
      sensitive: "domain_not_allowed",
      url: "https://autre.test/x",
    });
    expect(h.driver.pages[0]!.calls).toEqual([]);
    h.core.respondToPermission.execute("req-1", true);
    expect(await pending).toMatchObject({ ok: true });
    expect(h.driver.pages[0]!.calls).toEqual(["navigate https://autre.test/x"]);
  });

  it("liste vide : toute navigation demande", async () => {
    const { h, run } = setup({}, { browser: { allowedDomains: [] } });
    void run("navigate", { url: "https://example.com/" });
    await vi.waitFor(() => expect(h.publisher.ofKind("PermissionRequested")).toHaveLength(1));
  });

  it("clic sur un lien hors liste : après accord, la navigation de premier niveau est autorisée", async () => {
    const link: ElementFacts = {
      tag: "a",
      role: "link",
      name: "Ailleurs",
      href: "https://autre.test/p",
      inForm: false,
      download: false,
    };
    const { h, run } = setup({ e1: link }, policy);
    const pending = run("click", { ref: "e1" });
    await vi.waitFor(() => expect(h.publisher.ofKind("PermissionRequested")).toHaveLength(1));
    h.core.respondToPermission.execute("req-1", true);
    await pending;
    expect(lastPage(h).calls).toEqual([
      "inspect e1",
      "inspect e1",
      "allow https://autre.test/p",
      "click e1",
    ]);
  });
});

describe("RunBrowserTool — « Arrêter »", () => {
  it("ferme le navigateur, l'action en cours devient stopped, état stopped jusqu'à la fin de la tâche", async () => {
    const { h, run } = setup({ e1: button() });
    await run("snapshot");
    let release!: () => void;
    lastPage(h).clickGate = new Promise<void>((resolve) => (release = resolve));
    const pending = run("click", { ref: "e1" });
    await vi.waitFor(() => expect(lastPage(h).calls).toContain("click e1"));

    expect(await h.core.stopBrowser.execute("a1")).toBe(true);
    release();
    const result = await pending;
    expect(result).toMatchObject({ ok: false });
    expect(lastPage(h).closed).toBe(true);
    expect(entries(h).at(-1)).toMatchObject({ kind: "click", outcome: "stopped" });
    expect(states(h).at(-1)).toBe("stopped");

    // Plus aucune action, pas de nouveau lancement.
    const after = await run("navigate", { url: "https://example.com" });
    expect(after).toMatchObject({ ok: false });
    expect(h.driver.launches).toHaveLength(1);
    expect(entries(h).at(-1)).toMatchObject({ kind: "navigate", outcome: "stopped" });
    expect(states(h).at(-1)).toBe("stopped");
  });

  it("annule les demandes d'accord en attente du navigateur : action stopped", async () => {
    const { h, run } = setup({ e1: submit() });
    const pending = run("click", { ref: "e1" });
    await vi.waitFor(() => expect(h.publisher.ofKind("PermissionRequested")).toHaveLength(1));
    await h.core.stopBrowser.execute("a1");
    expect(await pending).toMatchObject({ ok: false });
    expect(h.publisher.ofKind("PermissionResolved")).toEqual([
      expect.objectContaining({ requestId: "req-1", outcome: "cancelled" }),
    ]);
    expect(entries(h).at(-1)).toMatchObject({ outcome: "stopped", sensitive: "form_submit" });
    expect(lastPage(h).calls).not.toContain("click e1");
  });

  it("n'annule pas les demandes d'accord des autres outils de l'agent", async () => {
    const { h, run, launch } = setup({ e1: submit() });
    await run("snapshot");
    const bash = launch.callbacks.askPermission(
      { tool: "Bash", input: { command: "ls" }, toolUseId: "u1" },
      launch.signal,
    );
    await h.core.stopBrowser.execute("a1");
    h.core.respondToPermission.execute("req-1", true);
    expect(await bash).toEqual({ behavior: "allow" });
  });

  it("avant tout usage : l'état devient stopped, le navigateur ne se lance jamais", async () => {
    const { h, run } = setup();
    expect(await h.core.stopBrowser.execute("a1")).toBe(true);
    expect(states(h)).toEqual(["stopped"]);
    expect(await run("snapshot")).toMatchObject({ ok: false });
    expect(h.driver.launches).toHaveLength(0);
  });

  it("arrêt pendant le lancement : le navigateur lancé est refermé aussitôt", async () => {
    const { h, run } = setup();
    let release!: () => void;
    h.driver.launchGate = new Promise<void>((resolve) => (release = resolve));
    const pending = run("snapshot");
    await vi.waitFor(() => expect(h.driver.launches).toHaveLength(1));
    await h.core.stopBrowser.execute("a1");
    release();
    expect(await pending).toMatchObject({ ok: false });
    await flush();
    expect(h.driver.pages[0]!.closed).toBe(true);
    expect(states(h).at(-1)).toBe("stopped");
  });

  it("agent sans navigateur ni tâche : false", async () => {
    const h = createHarness();
    expect(await h.core.stopBrowser.execute("a1")).toBe(false);
    h.core.assignTask.execute(assignCommand());
    expect(await h.core.stopBrowser.execute("a1")).toBe(false);
  });

  it("arrêter deux fois : sans effet la seconde fois", async () => {
    const { h } = setup();
    await h.core.stopBrowser.execute("a1");
    await h.core.stopBrowser.execute("a1");
    expect(states(h)).toEqual(["stopped"]);
  });
});

describe("RunBrowserTool — fin de session", () => {
  it("fin de tâche réussie : navigateur fermé, état idle, plus d'action possible", async () => {
    const { h, launch, run } = setup();
    await run("snapshot");
    launch.push({
      kind: "completed",
      result: "ok",
      usage: {
        inputTokens: 0,
        outputTokens: 0,
        cacheReadInputTokens: 0,
        cacheCreationInputTokens: 0,
        costUsd: 0,
        durationMs: 1,
        numTurns: 1,
      },
    });
    await vi.waitFor(() => expect(lastPage(h).closed).toBe(true));
    expect(states(h).at(-1)).toBe("idle");
    expect(h.publisher.ofKind("BrowserStateChanged").at(-1)).toMatchObject({ taskId: "t1" });
    expect(await run("snapshot")).toMatchObject({ ok: false });
    expect(h.driver.launches).toHaveLength(1);
  });

  it("agent.interrupt : navigateur fermé, état idle", async () => {
    const { h, run } = setup();
    await run("snapshot");
    h.core.interruptAgent.execute("a1");
    await vi.waitFor(() => expect(lastPage(h).closed).toBe(true));
    expect(states(h).at(-1)).toBe("idle");
  });

  it("tâche sans usage du navigateur : rien à fermer, aucun état diffusé", async () => {
    const { h } = setup();
    h.core.interruptAgent.execute("a1");
    await flush();
    expect(states(h)).toEqual([]);
    expect(h.driver.launches).toHaveLength(0);
  });

  it("fin pendant une action sensible en attente : demande annulée, action stopped", async () => {
    const { h, run } = setup({ e1: submit() });
    const pending = run("click", { ref: "e1" });
    await vi.waitFor(() => expect(h.publisher.ofKind("PermissionRequested")).toHaveLength(1));
    h.core.interruptAgent.execute("a1");
    expect(await pending).toMatchObject({ ok: false });
    expect(entries(h).at(-1)).toMatchObject({ outcome: "stopped" });
  });

  it("une erreur à la fermeture est journalisée, jamais propagée", async () => {
    const { h, run } = setup();
    await run("snapshot");
    lastPage(h).close = () => Promise.reject(new Error("déjà mort"));
    h.core.interruptAgent.execute("a1");
    await vi.waitFor(() => expect(h.logger.errors.length).toBeGreaterThan(0));
  });
});
