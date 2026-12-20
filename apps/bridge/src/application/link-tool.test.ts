import { describe, expect, it, vi } from "vitest";
import { MAX_PENDING_LINKS } from "./link-tool";
import {
  createToolHarness,
  PLUGINS_ROOT,
  pluginRef,
  settle,
  type ToolHarness,
} from "../testing/tool-harness";

const ORIGIN = "https://app.example";

function statuses(h: ToolHarness): string[] {
  return h.publisher
    .ofKind("ToolStatusChanged")
    .map(({ report }) => `${report.toolId}:${report.status}`);
}

/** Plugin présent dans le dossier des plugins des tests. */
function plugin(h: ToolHarness, id = "mon-plugin", path = id) {
  h.fs.addDir(`${PLUGINS_ROOT}/${path}`);
  return pluginRef({ id, name: id, path });
}

function expectedFingerprint(h: ToolHarness, ref = pluginRef()): string {
  const inspection = h.core.inspector.inspect(ref);
  if (inspection.outcome !== "ready") throw new Error("attendu : ready");
  return inspection.fingerprint;
}

describe("LinkTool : demande de liaison d'un plugin (#290)", () => {
  it("référence invalide : invalid, aucune invite", () => {
    const h = createToolHarness();
    h.core.linkTool.execute(pluginRef({ path: "../evasion" }), ORIGIN);
    expect(statuses(h)).toEqual(["mon-plugin:invalid"]);
    expect(h.consent.asked).toHaveLength(0);
  });

  it("déjà reliée : linked, sans invite", () => {
    const h = createToolHarness();
    const ref = plugin(h);
    h.registry.approve("mon-plugin", expectedFingerprint(h, ref));
    h.core.linkTool.execute(ref, ORIGIN);
    expect(statuses(h)).toEqual(["mon-plugin:linked"]);
    expect(h.consent.asked).toHaveLength(0);
  });

  it("diffuse awaiting_local_approval, affiche la demande locale, puis linked après l'accord", async () => {
    const h = createToolHarness();
    const ref = plugin(h);
    h.core.linkTool.execute(ref, ORIGIN);

    expect(statuses(h)).toEqual(["mon-plugin:awaiting_local_approval"]);
    expect(h.consent.asked).toHaveLength(1);
    expect(h.consent.asked[0]!.collects).toBe("none");
    expect(h.consent.asked[0]!.lines.join("\n")).toContain(ORIGIN);
    expect(h.core.linkTool.isAwaiting("mon-plugin", expectedFingerprint(h, ref))).toBe(true);
    // Rien n'est approuvé tant que l'utilisateur n'a pas répondu.
    expect(h.registry.approvals.size).toBe(0);

    h.consent.answer({ approved: true });
    await vi.waitFor(() =>
      expect(statuses(h)).toEqual(["mon-plugin:awaiting_local_approval", "mon-plugin:linked"]),
    );
    expect(h.registry.approvedFingerprint("mon-plugin")).toBe(expectedFingerprint(h, ref));
    expect(h.core.linkTool.isAwaiting("mon-plugin", expectedFingerprint(h, ref))).toBe(false);
  });

  it("refus par défaut : unlinked, rien d'enregistré", async () => {
    const h = createToolHarness();
    h.core.linkTool.execute(plugin(h), ORIGIN);
    h.consent.answer({ approved: false });
    await vi.waitFor(() => expect(statuses(h).at(-1)).toBe("mon-plugin:unlinked"));
    expect(h.registry.approvals.size).toBe(0);
  });

  it("une demande à la fois : la suivante n'est affichée qu'après la réponse à la première", async () => {
    const h = createToolHarness();
    h.core.linkTool.execute(plugin(h, "a"), ORIGIN);
    h.core.linkTool.execute(plugin(h, "b"), ORIGIN);
    expect(h.consent.asked).toHaveLength(1);
    h.consent.answer({ approved: false });
    await vi.waitFor(() => expect(h.consent.asked).toHaveLength(2));
    expect(h.consent.asked[1]!.lines.join("\n")).toContain("b");
  });

  it("doublons fusionnés : une seule invite pour la même référence", async () => {
    const h = createToolHarness();
    const ref = plugin(h);
    h.core.linkTool.execute(ref, ORIGIN);
    h.core.linkTool.execute(ref, ORIGIN);
    h.core.linkTool.execute(ref, ORIGIN);
    expect(h.consent.asked).toHaveLength(1);
    h.consent.answer({ approved: true });
    await vi.waitFor(() => expect(statuses(h).at(-1)).toBe("mon-plugin:linked"));
    expect(statuses(h).filter((s) => s.endsWith(":linked"))).toHaveLength(1);
    expect(h.consent.asked).toHaveLength(1);
  });

  it("file bornée : au-delà de la limite, unlinked avec un message, sans invite", async () => {
    const h = createToolHarness();
    for (let i = 0; i < MAX_PENDING_LINKS; i += 1) {
      h.core.linkTool.execute(plugin(h, `s${i}`), ORIGIN);
    }
    h.core.linkTool.execute(plugin(h, "trop"), ORIGIN);
    await settle();
    const last = h.publisher.ofKind("ToolStatusChanged").at(-1)!.report;
    expect(last).toMatchObject({ toolId: "trop", status: "unlinked" });
    expect(last.message).toMatch(/trop de demandes/i);
    expect(h.consent.asked).toHaveLength(1);
  });

  it("l'attente et l'échec parlent de « cet ordinateur », valable pour le CLI comme pour le bureau", async () => {
    const h = createToolHarness();
    h.core.linkTool.execute(plugin(h), ORIGIN);
    const waiting = h.publisher.ofKind("ToolStatusChanged").at(-1)!.report;
    expect(waiting.message).toMatch(/cet ordinateur/i);
    expect(waiting.message).not.toMatch(/terminal/i);
    h.consent.fail(new Error("saisie impossible"));
    await vi.waitFor(() => expect(statuses(h).at(-1)).toBe("mon-plugin:unlinked"));
    const failed = h.publisher.ofKind("ToolStatusChanged").at(-1)!.report;
    expect(failed.message).toMatch(/cet ordinateur/i);
    expect(failed.message).not.toMatch(/terminal/i);
  });

  it("sans terminal interactif : reste awaiting_local_approval avec la consigne, sans invite", () => {
    const h = createToolHarness();
    h.consent.interactive = false;
    h.core.linkTool.execute(plugin(h), ORIGIN);
    const report = h.publisher.ofKind("ToolStatusChanged").at(-1)!.report;
    expect(report.status).toBe("awaiting_local_approval");
    expect(report.message).toMatch(/lancez le bridge dans un terminal/i);
    expect(h.consent.asked).toHaveLength(0);
    expect(h.registry.approvals.size).toBe(0);
  });

  it("référence modifiée (changed) : la nouvelle approbation remplace l'ancienne", async () => {
    const h = createToolHarness();
    const old = plugin(h, "mon-plugin", "ancien");
    h.registry.approve("mon-plugin", expectedFingerprint(h, old));

    const moved = plugin(h, "mon-plugin", "nouveau");
    expect(h.core.inspector.inspect(moved).report.status).toBe("changed");
    h.core.linkTool.execute(moved, ORIGIN);
    await settle();
    expect(h.consent.asked[0]!.warnings.join(" ")).toMatch(/remplace/i);
    h.consent.answer({ approved: true });
    await vi.waitFor(() => expect(statuses(h).at(-1)).toBe("mon-plugin:linked"));
    expect(h.registry.approvedFingerprint("mon-plugin")).toBe(expectedFingerprint(h, moved));
  });

  it("demande obsolète : B (même identifiant, autre chemin) en file est reconstruite après l'accord de A", async () => {
    const h = createToolHarness();
    const a = plugin(h, "mon-plugin", "a");
    const b = plugin(h, "mon-plugin", "b");
    h.core.linkTool.execute(a, ORIGIN);
    await settle();
    h.core.linkTool.execute(b, ORIGIN);
    await settle();
    expect(h.consent.asked).toHaveLength(1);
    expect(h.consent.asked[0]!.warnings.join(" ")).not.toMatch(/remplace/i);

    h.consent.answer({ approved: true });
    await vi.waitFor(() => expect(h.consent.asked).toHaveLength(2));
    // A est maintenant autorisée : B la remplace, et l'invite le dit.
    expect(h.consent.asked[1]!.warnings.join(" ")).toMatch(/remplace/i);

    h.consent.answer({ approved: true });
    await vi.waitFor(() => expect(statuses(h).at(-1)).toBe("mon-plugin:linked"));
    expect(h.registry.approvedFingerprint("mon-plugin")).toBe(expectedFingerprint(h, b));
  });

  it("délai dépassé sur la demande locale : unlinked avec la consigne de relancer", async () => {
    const h = createToolHarness();
    h.core.linkTool.execute(plugin(h), ORIGIN);
    h.consent.answer({ approved: false, reason: "timeout" });
    await vi.waitFor(() => expect(statuses(h).at(-1)).toBe("mon-plugin:unlinked"));
    const report = h.publisher.ofKind("ToolStatusChanged").at(-1)!.report;
    expect(report.message).toMatch(/délai dépassé : relancez la liaison/i);
  });

  it("échec de la saisie locale : unlinked, message générique", async () => {
    const h = createToolHarness();
    h.core.linkTool.execute(plugin(h), ORIGIN);
    h.consent.fail(new Error("terminal fermé"));
    await vi.waitFor(() => expect(statuses(h).at(-1)).toBe("mon-plugin:unlinked"));
    expect(h.registry.approvals.size).toBe(0);
  });

  it("échec d'enregistrement : unlinked, rien d'autorisé", async () => {
    const h = createToolHarness();
    h.registry.failOnApprove = new Error("écriture impossible");
    h.core.linkTool.execute(plugin(h), ORIGIN);
    await settle();
    h.consent.answer({ approved: true });
    await vi.waitFor(() => expect(statuses(h).at(-1)).toBe("mon-plugin:unlinked"));
    expect(h.registry.approvals.size).toBe(0);
  });

  it("arrêt du bridge : la demande en cours est refusée", async () => {
    const h = createToolHarness();
    h.core.linkTool.execute(plugin(h), ORIGIN);
    h.core.abort();
    await vi.waitFor(() => expect(statuses(h).at(-1)).toBe("mon-plugin:unlinked"));
    expect(h.registry.approvals.size).toBe(0);
  });
});
