import { describe, expect, it, vi } from "vitest";
import { MAX_PENDING_LINKS } from "./link-tool";
import { createToolHarness, PLUGINS_ROOT, pluginRef, settle } from "../testing/tool-harness";

const ORIGIN = "https://app.example";
const BROWSER = { kind: "browser", id: "browser", name: "Navigateur" } as const;

type Harness = ReturnType<typeof createToolHarness>;

const statuses = (h: Harness): string[] =>
  h.publisher.ofKind("ToolStatusChanged").map(({ report }) => `${report.toolId}:${report.status}`);

describe("LinkTool — navigateur", () => {
  it("déjà utilisable : linked, ni invite ni téléchargement", () => {
    const h = createToolHarness();
    h.locator.executable = "/usr/bin/google-chrome";
    h.core.linkTool.execute(BROWSER, ORIGIN);
    expect(statuses(h)).toEqual(["browser:linked"]);
    expect(h.consent.asked).toHaveLength(0);
    expect(h.installer.calls).toBe(0);
  });

  it("affiche dans le terminal la demande de téléchargement de Chromium, refus par défaut", async () => {
    const h = createToolHarness();
    h.core.linkTool.execute(BROWSER, ORIGIN);
    expect(statuses(h)).toEqual(["browser:awaiting_local_approval"]);
    expect(h.consent.asked).toHaveLength(1);
    const prompt = h.consent.asked[0]!;
    const text = [prompt.title, ...prompt.lines, ...prompt.warnings].join("\n");
    expect(text).toContain(ORIGIN);
    expect(text).toContain("Chromium");
    expect(text).toContain("150 Mo");
    expect(text).toContain(h.installer.directory);
    expect(prompt.collects).toBe("none");
    expect(prompt.question).toMatch(/non par défaut/);
    // Rien n'est téléchargé avant la réponse locale.
    expect(h.installer.calls).toBe(0);

    h.consent.answer({ approved: false });
    await vi.waitFor(() =>
      expect(statuses(h)).toEqual(["browser:awaiting_local_approval", "browser:unlinked"]),
    );
    expect(h.installer.calls).toBe(0);
  });

  it("accord : lance l'installation, puis linked quand le navigateur est trouvable", async () => {
    const h = createToolHarness();
    h.core.linkTool.execute(BROWSER, ORIGIN);
    h.consent.answer({ approved: true });
    await vi.waitFor(() => expect(statuses(h).at(-1)).toBe("browser:linked"));
    expect(h.installer.calls).toBe(1);
    expect(statuses(h)).toEqual([
      "browser:awaiting_local_approval",
      "browser:awaiting_local_approval", // téléchargement en cours
      "browser:linked",
    ]);
  });

  it("échec du téléchargement : unreachable", async () => {
    const h = createToolHarness();
    h.installer.outcome = "failed";
    h.core.linkTool.execute(BROWSER, ORIGIN);
    h.consent.answer({ approved: true });
    await vi.waitFor(() => expect(statuses(h).at(-1)).toBe("browser:unreachable"));
  });

  it("installation terminée mais navigateur introuvable : unreachable", async () => {
    const h = createToolHarness();
    h.installer.outcome = "ok_but_missing";
    h.core.linkTool.execute(BROWSER, ORIGIN);
    h.consent.answer({ approved: true });
    await vi.waitFor(() => expect(statuses(h).at(-1)).toBe("browser:unreachable"));
  });

  it("l'installeur lève : unreachable, cause journalisée, jamais dans le message diffusé", async () => {
    const h = createToolHarness();
    h.installer.outcome = "throws";
    h.core.linkTool.execute(BROWSER, ORIGIN);
    h.consent.answer({ approved: true });
    await vi.waitFor(() => expect(statuses(h).at(-1)).toBe("browser:unreachable"));
    expect(h.logger.errors).toHaveLength(1);
    const report = h.publisher.ofKind("ToolStatusChanged").at(-1)!.report;
    expect(report.message ?? "").not.toContain("boom");
  });

  it("sans terminal interactif : awaiting_local_approval avec la marche à suivre", () => {
    const h = createToolHarness();
    h.consent.interactive = false;
    h.core.linkTool.execute(BROWSER, ORIGIN);
    expect(statuses(h)).toEqual(["browser:awaiting_local_approval"]);
    expect(h.consent.asked).toHaveLength(0);
    expect(h.installer.calls).toBe(0);
  });

  it("fusionne les demandes en double pendant l'attente", () => {
    const h = createToolHarness();
    h.core.linkTool.execute(BROWSER, ORIGIN);
    h.core.linkTool.execute(BROWSER, ORIGIN);
    expect(h.consent.asked).toHaveLength(1);
    expect(statuses(h)).toEqual([
      "browser:awaiting_local_approval",
      "browser:awaiting_local_approval",
    ]);
  });

  it("partage la file avec les autres liaisons : une demande à la fois dans le terminal", async () => {
    const h = createToolHarness();
    h.fs.addDir(`${PLUGINS_ROOT}/acme/outils`);
    h.core.linkTool.execute(pluginRef(), ORIGIN);
    await settle();
    h.core.linkTool.execute(BROWSER, ORIGIN);
    expect(h.consent.asked).toHaveLength(1);
    h.consent.answer({ approved: false });
    await vi.waitFor(() => expect(h.consent.asked).toHaveLength(2));
    expect(h.consent.asked[1]!.title).toMatch(/navigateur/i);
  });

  it("file pleine : la demande du navigateur est refusée avec un message", () => {
    const h = createToolHarness();
    for (let i = 0; i < MAX_PENDING_LINKS; i += 1) {
      h.fs.addDir(`${PLUGINS_ROOT}/s${i}`);
      h.core.linkTool.execute(pluginRef({ id: `s${i}`, path: `s${i}` }), ORIGIN);
    }
    h.core.linkTool.execute(BROWSER, ORIGIN);
    expect(statuses(h).at(-1)).toBe("browser:unlinked");
  });

  it("l'arrêt du bridge refuse la demande affichée : aucun téléchargement", async () => {
    const h = createToolHarness();
    h.core.linkTool.execute(BROWSER, ORIGIN);
    h.core.abort();
    await vi.waitFor(() => expect(statuses(h).at(-1)).toBe("browser:unlinked"));
    expect(h.installer.calls).toBe(0);
  });
});
