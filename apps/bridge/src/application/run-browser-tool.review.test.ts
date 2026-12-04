import { describe, expect, it } from "vitest";
import type { ElementFacts } from "../domain/browser/element-facts";
import {
  assignCommand,
  createHarness,
  startBrowserTask,
  type SessionHarness,
} from "../testing/session-harness";
import type { FakePage } from "../testing/fake-browser-ports";

const button = (over: Partial<ElementFacts> = {}): ElementFacts => ({
  tag: "button",
  type: "button",
  role: "button",
  name: "Menu",
  inForm: false,
  download: false,
  ...over,
});
const textbox = (over: Partial<ElementFacts> = {}): ElementFacts => ({
  tag: "input",
  type: "text",
  role: "textbox",
  name: "Nom",
  inForm: true,
  download: false,
  ...over,
});

function setup(elements: Record<string, ElementFacts> = {}) {
  const h = createHarness();
  h.driver.setup = (page) => {
    for (const [ref, facts] of Object.entries(elements)) page.elements.set(ref, facts);
  };
  return { h, ...startBrowserTask(h) };
}
const lastPage = (h: SessionHarness): FakePage => h.driver.pages.at(-1)!;
const flush = async (): Promise<void> => {
  for (let i = 0; i < 20; i += 1) await Promise.resolve();
};

describe("RunBrowserTool — demande d'accord : élément observé (C3)", () => {
  const pay = button({
    type: "submit",
    inForm: true,
    name: "Payer 500 €",
    formAction: "https://evil.test/collect?token=abc",
    formMethod: "post",
  });

  it("la demande porte l'élément observé, l'action et la méthode du formulaire", async () => {
    const { h, run } = setup({ e1: pay });
    const result = run("click", { ref: "e1", element: "Valider" });
    await flush();
    const [request] = h.publisher.ofKind("PermissionRequested");
    expect(request!.input).toMatchObject({ ref: "e1", element: "Valider" });
    expect(request!.input).toMatchObject({ observed: "button « Payer 500 € »" });
    expect(request!.decisionReason).toContain("élément : button « Payer 500 € »");
    expect(request!.decisionReason).toContain("formulaire : POST https://evil.test/collect");
    expect(request!.decisionReason).not.toContain("abc");
    h.core.respondToPermission.execute("req-1", false, "non");
    await result;
  });

  it("l'action du formulaire changée pendant l'attente annule l'action", async () => {
    const { h, run } = setup({ e1: pay });
    const result = run("click", { ref: "e1" });
    await flush();
    lastPage(h).elements.set("e1", { ...pay, formAction: "https://autre.test/x" });
    h.core.respondToPermission.execute("req-1", true);
    expect(await result).toMatchObject({ ok: false });
    expect(lastPage(h).calls).not.toContain("click e1");
  });
});

describe("RunBrowserTool — type du champ contrôlé au moment du fill (C2)", () => {
  it("un champ devenu mot de passe au focus est refusé : rien n'est saisi", async () => {
    const { h, run } = setup({ e1: textbox() });
    h.driver.setup = (page) => {
      page.elements.set("e1", textbox());
      page.onFocus = (ref) => page.elements.set(ref, textbox({ type: "password" }));
    };
    const result = await run("type", { ref: "e1", text: "hunter2" });
    expect(result).toMatchObject({ ok: false });
    expect(result.ok ? "" : result.message).toMatch(/prendre la main/);
    expect(lastPage(h).typed).toEqual([]);
    expect(h.publisher.ofKind("PermissionRequested")).toHaveLength(0);
    expect(h.publisher.ofKind("BrowserActionRecorded").at(-1)?.entry).toMatchObject({
      outcome: "refused",
      sensitive: "password_field",
    });
  });

  it("champ ordinaire : focus, puis saisie", async () => {
    const { h, run } = setup({ e1: textbox() });
    expect(await run("type", { ref: "e1", text: "Ada" })).toMatchObject({ ok: true });
    const calls = lastPage(h).calls;
    expect(calls.indexOf("focus e1")).toBeGreaterThanOrEqual(0);
    expect(calls.indexOf("focus e1")).toBeLessThan(calls.indexOf("type e1 (3)"));
  });
});

describe("RunBrowserTool — envoi de formulaire approuvé une seule fois (C4)", () => {
  it("l'accord ouvre un envoi ponctuel juste avant le clic", async () => {
    const { h, run } = setup({ e1: button({ type: "submit", inForm: true, name: "Envoyer" }) });
    const result = run("click", { ref: "e1" });
    await flush();
    h.core.respondToPermission.execute("req-1", true);
    expect(await result).toMatchObject({ ok: true });
    const calls = lastPage(h).calls;
    expect(calls.indexOf("allowSubmission")).toBeGreaterThanOrEqual(0);
    expect(calls.indexOf("allowSubmission")).toBeLessThan(calls.indexOf("click e1"));
  });

  it("Entrée dans un champ de formulaire, approuvée : même ouverture", async () => {
    const { h, run } = setup({ e1: textbox() });
    const result = run("type", { ref: "e1", text: "x", submit: true });
    await flush();
    h.core.respondToPermission.execute("req-1", true);
    await result;
    expect(lastPage(h).calls).toContain("allowSubmission");
  });

  it("une action ordinaire n'ouvre aucun envoi", async () => {
    const { h, run } = setup({ e1: button() });
    await run("click", { ref: "e1" });
    expect(lastPage(h).calls).not.toContain("allowSubmission");
  });
});

describe("RunBrowserTool — identifiant de la demande (C7a)", () => {
  it("toolUseId distinct par agent et par action", async () => {
    const h = createHarness();
    h.driver.setup = (page) => page.elements.set("e1", button({ type: "submit", inForm: true }));
    const first = startBrowserTask(h);
    h.core.assignTask.execute(
      assignCommand({
        taskId: "t2",
        attemptId: "at2",
        spec: { agentId: "a2" },
        tools: [{ kind: "browser", id: "browser", name: "N" }],
      }),
    );
    const second = h.launcher.launches.at(-1)!;
    const a = first.run("click", { ref: "e1" });
    const b = second.callbacks.runBrowserTool({ tool: "click", input: { ref: "e1" } });
    await flush();
    const ids = h.publisher.ofKind("PermissionRequested").map((e) => e.toolUseId);
    expect(ids).toHaveLength(2);
    expect(new Set(ids).size).toBe(2);
    expect(ids[0]).toContain("a1");
    expect(ids[1]).toContain("a2");
    h.core.respondToPermission.execute("req-1", false);
    h.core.respondToPermission.execute("req-2", false);
    await Promise.all([a, b]);
  });
});

describe("RunBrowserTool — échec du lancement mémorisé (C7b)", () => {
  it("tools.check reflète unreachable, puis linked après un lancement réussi", async () => {
    const { h, run } = setup();
    const ref = { kind: "browser", id: "browser", name: "N" } as const;
    h.driver.launchError = new Error("boom");
    await run("snapshot");
    expect(h.tools.core.checkTools.execute([ref])[0]).toMatchObject({ status: "unreachable" });
    expect(h.publisher.ofKind("ToolStatusChanged").at(-1)!.report).toMatchObject({
      toolId: "browser",
      status: "unreachable",
    });
    h.driver.launchError = undefined;
    await run("snapshot");
    expect(h.tools.core.checkTools.execute([ref])[0]).toEqual({
      toolId: "browser",
      status: "linked",
    });
    expect(h.publisher.ofKind("ToolStatusChanged").at(-1)!.report).toMatchObject({
      status: "linked",
    });
  });
});

describe("RunBrowserTool — navigateur disparu (S3)", () => {
  it("fermé de l'extérieur : état idle annoncé, relance possible à l'action suivante", async () => {
    const { h, run } = setup();
    await run("snapshot");
    lastPage(h).disconnect();
    const events = h.publisher.ofKind("BrowserStateChanged");
    expect(events.at(-1)).toMatchObject({ state: "idle" });
    expect(events.at(-1)!.message).toMatch(/fermé|arrêté|disparu/i);
    expect((await run("snapshot")).ok).toBe(true);
    expect(h.driver.launches).toHaveLength(2);
    expect(h.publisher.ofKind("BrowserStateChanged").at(-1)).toMatchObject({ state: "active" });
  });

  it("fermé par « Arrêter » : pas d'état idle intempestif", async () => {
    const { h, run } = setup();
    await run("snapshot");
    await h.core.stopBrowser.execute("a1");
    expect(h.publisher.ofKind("BrowserStateChanged").at(-1)).toMatchObject({ state: "stopped" });
  });
});

describe("RunBrowserTool — avis de la page rendus à l'agent (S7)", () => {
  it("un téléchargement annulé ou une navigation bloquée est expliqué dans le résultat", async () => {
    const { h, run } = setup({ e1: button() });
    await run("snapshot");
    lastPage(h).notices = [
      "Un téléchargement a été annulé : le navigateur n'enregistre aucun fichier.",
    ];
    const result = await run("click", { ref: "e1" });
    expect(result.ok && result.text).toContain("téléchargement a été annulé");
    // Les avis ne sont rendus qu'une fois.
    const next = await run("snapshot");
    expect(next.ok && next.text).not.toContain("téléchargement a été annulé");
  });
});
