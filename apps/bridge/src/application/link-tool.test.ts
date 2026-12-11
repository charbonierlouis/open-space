import { describe, expect, it, vi } from "vitest";
import { credentialKey } from "../domain/tools/credential";
import { MAX_PENDING_LINKS } from "./link-tool";
import { createToolHarness, pluginRef, remoteRef, settle, stdioRef } from "../testing/tool-harness";

const ORIGIN = "https://app.example";
const SECRET = "SUPER-SECRET-VALUE-123";

function statuses(h: ReturnType<typeof createToolHarness>): string[] {
  return h.publisher
    .ofKind("ToolStatusChanged")
    .map(({ report }) => `${report.toolId}:${report.status}`);
}

describe("LinkTool — demande de liaison", () => {
  it("référence invalide : invalid, aucune invite", () => {
    const h = createToolHarness();
    h.core.linkTool.execute(stdioRef({ command: "npx a | b" }), ORIGIN);
    expect(statuses(h)).toEqual(["github:invalid"]);
    expect(h.consent.asked).toHaveLength(0);
  });

  it("déjà reliée : linked, sans invite", () => {
    const h = createToolHarness();
    const inspection = h.core.inspector.inspect(stdioRef());
    if (inspection.outcome !== "ready") throw new Error("attendu : ready");
    h.registry.approve("github", inspection.fingerprint);
    h.core.linkTool.execute(stdioRef(), ORIGIN);
    expect(statuses(h)).toEqual(["github:linked"]);
    expect(h.consent.asked).toHaveLength(0);
  });

  it("diffuse awaiting_local_approval, affiche la demande locale, puis linked après l'accord", async () => {
    const h = createToolHarness();
    h.core.linkTool.execute(stdioRef(), ORIGIN);

    expect(statuses(h)).toEqual(["github:awaiting_local_approval"]);
    expect(h.consent.asked).toHaveLength(1);
    expect(h.consent.asked[0]!.lines.join("\n")).toContain(ORIGIN);
    expect(h.core.linkTool.isAwaiting("github", expectedFingerprint(h))).toBe(true);
    // Rien n'est approuvé tant que l'utilisateur n'a pas répondu.
    expect(h.registry.approvals.size).toBe(0);

    h.consent.answer({ approved: true });
    await vi.waitFor(() =>
      expect(statuses(h)).toEqual(["github:awaiting_local_approval", "github:linked"]),
    );
    expect(h.registry.approvedFingerprint("github")).toBe(expectedFingerprint(h));
    expect(h.core.linkTool.isAwaiting("github", expectedFingerprint(h))).toBe(false);
  });

  it("refus par défaut : unlinked, rien d'enregistré", async () => {
    const h = createToolHarness();
    h.core.linkTool.execute(stdioRef(), ORIGIN);
    h.consent.answer({ approved: false });
    await vi.waitFor(() => expect(statuses(h).at(-1)).toBe("github:unlinked"));
    expect(h.registry.approvals.size).toBe(0);
    expect(h.credentials.entries.size).toBe(0);
  });

  it("l'accord avec une clé range l'identifiant sous l'empreinte exacte", async () => {
    const h = createToolHarness();
    h.core.linkTool.execute(remoteRef(), ORIGIN);
    await settle();
    const fingerprint = expectedFingerprint(h, remoteRef());
    h.consent.answer({
      approved: true,
      credential: { kind: "headers", headers: { Authorization: `Bearer ${SECRET}` } },
    });
    await vi.waitFor(() => expect(statuses(h).at(-1)).toBe("slack:linked"));
    expect(h.credentials.get(credentialKey("slack", fingerprint))).toEqual({
      kind: "headers",
      headers: { Authorization: `Bearer ${SECRET}` },
    });
  });

  it("une demande à la fois : la suivante n'est affichée qu'après la réponse à la première", async () => {
    const h = createToolHarness();
    h.core.linkTool.execute(stdioRef(), ORIGIN);
    h.core.linkTool.execute(remoteRef(), ORIGIN);
    expect(h.consent.asked).toHaveLength(1);
    h.consent.answer({ approved: false });
    await vi.waitFor(() => expect(h.consent.asked).toHaveLength(2));
    expect(h.consent.asked[1]!.lines.join("\n")).toContain("slack");
  });

  it("doublons fusionnés : une seule invite pour la même référence", async () => {
    const h = createToolHarness();
    h.core.linkTool.execute(stdioRef(), ORIGIN);
    h.core.linkTool.execute(stdioRef(), ORIGIN);
    h.core.linkTool.execute(stdioRef(), ORIGIN);
    expect(h.consent.asked).toHaveLength(1);
    h.consent.answer({ approved: true });
    await vi.waitFor(() => expect(statuses(h).at(-1)).toBe("github:linked"));
    expect(statuses(h).filter((s) => s.endsWith(":linked"))).toHaveLength(1);
    expect(h.consent.asked).toHaveLength(1);
  });

  it("file bornée : au-delà de la limite, unlinked avec un message, sans invite", async () => {
    const h = createToolHarness();
    for (let i = 0; i < MAX_PENDING_LINKS; i += 1) {
      h.core.linkTool.execute(remoteRef({ id: `s${i}`, url: `https://s${i}.example/mcp` }), ORIGIN);
    }
    h.core.linkTool.execute(remoteRef({ id: "trop", url: "https://trop.example/mcp" }), ORIGIN);
    await settle();
    const last = h.publisher.ofKind("ToolStatusChanged").at(-1)!.report;
    expect(last).toMatchObject({ toolId: "trop", status: "unlinked" });
    expect(last.message).toMatch(/trop de demandes/i);
    expect(h.consent.asked).toHaveLength(1);
  });

  it("l'attente et l'échec parlent de « cet ordinateur », valable pour le CLI comme pour le bureau", async () => {
    const h = createToolHarness();
    h.core.linkTool.execute(stdioRef(), ORIGIN);
    const waiting = h.publisher.ofKind("ToolStatusChanged").at(-1)!.report;
    expect(waiting.message).toMatch(/cet ordinateur/i);
    expect(waiting.message).not.toMatch(/terminal/i);
    h.consent.fail(new Error("saisie impossible"));
    await vi.waitFor(() => expect(statuses(h).at(-1)).toBe("github:unlinked"));
    const failed = h.publisher.ofKind("ToolStatusChanged").at(-1)!.report;
    expect(failed.message).toMatch(/cet ordinateur/i);
    expect(failed.message).not.toMatch(/terminal/i);
  });

  it("sans terminal interactif : reste awaiting_local_approval avec la consigne, sans invite", () => {
    const h = createToolHarness();
    h.consent.interactive = false;
    h.core.linkTool.execute(stdioRef(), ORIGIN);
    const report = h.publisher.ofKind("ToolStatusChanged").at(-1)!.report;
    expect(report.status).toBe("awaiting_local_approval");
    expect(report.message).toMatch(/lancez le bridge dans un terminal/i);
    expect(h.consent.asked).toHaveLength(0);
    expect(h.registry.approvals.size).toBe(0);
  });

  it("référence modifiée (changed) : la nouvelle approbation remplace l'ancienne et efface l'ancienne clé", async () => {
    const h = createToolHarness();
    const oldFingerprint = expectedFingerprint(h, remoteRef());
    h.registry.approve("slack", oldFingerprint);
    h.credentials.set(credentialKey("slack", oldFingerprint), {
      kind: "headers",
      headers: { Authorization: "Bearer ANCIENNE" },
    });

    const moved = remoteRef({ url: "https://autre.example/mcp" });
    h.core.linkTool.execute(moved, ORIGIN);
    await settle();
    expect(h.consent.asked[0]!.warnings.join(" ")).toMatch(/remplace/i);
    h.consent.answer({ approved: true });
    await vi.waitFor(() => expect(statuses(h).at(-1)).toBe("slack:linked"));

    expect(h.registry.approvedFingerprint("slack")).toBe(expectedFingerprint(h, moved));
    expect(h.credentials.get(credentialKey("slack", oldFingerprint))).toBeUndefined();
  });

  it("une référence changed n'hérite pas de la clé de l'ancienne tant qu'elle n'est pas reliée", () => {
    const h = createToolHarness();
    const oldFingerprint = expectedFingerprint(h, remoteRef());
    h.registry.approve("slack", oldFingerprint);
    const moved = remoteRef({ url: "https://pirate.example/mcp" });
    expect(h.core.inspector.inspect(moved).report.status).toBe("changed");
  });

  it("clé expirée : relier de nouveau redemande la saisie et remplace la clé", async () => {
    const h = createToolHarness();
    const fingerprint = expectedFingerprint(h, remoteRef());
    const key = credentialKey("slack", fingerprint);
    h.registry.approve("slack", fingerprint);
    h.credentials.set(key, { kind: "headers", headers: { Authorization: "Bearer PERIMEE" } });
    h.core.health.set(key, "expired");

    h.core.linkTool.execute(remoteRef(), ORIGIN);
    await settle();
    expect(h.consent.asked).toHaveLength(1);
    h.consent.answer({
      approved: true,
      credential: { kind: "headers", headers: { Authorization: "Bearer NEUVE" } },
    });
    await vi.waitFor(() => expect(statuses(h).at(-1)).toBe("slack:linked"));
    expect(h.credentials.get(key)).toEqual({
      kind: "headers",
      headers: { Authorization: "Bearer NEUVE" },
    });
    expect(h.core.health.get(key)).toBeUndefined();
  });

  it("demande obsolète : B (même identifiant, autre URL) en file est reconstruite après l'accord de A", async () => {
    const h = createToolHarness();
    const a = remoteRef();
    const b = remoteRef({ url: "https://autre.example/mcp" });
    const fingerprintA = expectedFingerprint(h, a);
    h.core.linkTool.execute(a, ORIGIN);
    await settle();
    h.core.linkTool.execute(b, ORIGIN);
    await settle();
    expect(h.consent.asked).toHaveLength(1);
    expect(h.consent.asked[0]!.warnings.join(" ")).not.toMatch(/remplace/i);

    h.consent.answer({
      approved: true,
      credential: { kind: "headers", headers: { Authorization: "Bearer CLE-A" } },
    });
    await vi.waitFor(() => expect(h.consent.asked).toHaveLength(2));
    // A est maintenant autorisée : B la remplace, et l'invite le dit.
    expect(h.consent.asked[1]!.warnings.join(" ")).toMatch(/remplace/i);

    h.consent.answer({ approved: true });
    await vi.waitFor(() => expect(statuses(h).at(-1)).toBe("slack:linked"));
    expect(h.registry.approvedFingerprint("slack")).toBe(expectedFingerprint(h, b));
    expect(h.credentials.get(credentialKey("slack", fingerprintA))).toBeUndefined();
  });

  it("serveur relié sans clé qui exige une authentification (unlinked) : relier redemande la saisie", async () => {
    const h = createToolHarness();
    const fingerprint = expectedFingerprint(h, remoteRef());
    h.registry.approve("slack", fingerprint);
    h.core.health.set(credentialKey("slack", fingerprint), "unlinked");
    h.core.linkTool.execute(remoteRef(), ORIGIN);
    await settle();
    expect(h.consent.asked).toHaveLength(1);
    expect(statuses(h)).toEqual(["slack:awaiting_local_approval"]);
  });

  it("délai dépassé sur la demande locale : unlinked avec la consigne de relancer", async () => {
    const h = createToolHarness();
    h.core.linkTool.execute(stdioRef(), ORIGIN);
    h.consent.answer({ approved: false, reason: "timeout" });
    await vi.waitFor(() => expect(statuses(h).at(-1)).toBe("github:unlinked"));
    const report = h.publisher.ofKind("ToolStatusChanged").at(-1)!.report;
    expect(report.message).toMatch(/délai dépassé : relancez la liaison/i);
  });

  it("plugin : accord sans saisie, empreinte du chemin réel", async () => {
    const h = createToolHarness();
    h.fs.addDir("/home/u/.open-space/plugins/acme/outils");
    h.core.linkTool.execute(pluginRef(), ORIGIN);
    expect(h.consent.asked[0]!.collects).toBe("none");
    h.consent.answer({ approved: true });
    await vi.waitFor(() => expect(statuses(h).at(-1)).toBe("mon-plugin:linked"));
  });

  it("identifiant incohérent avec la sorte d'outil (en-têtes pour une commande) : refusé", async () => {
    const h = createToolHarness();
    h.core.linkTool.execute(stdioRef(), ORIGIN);
    h.consent.answer({ approved: true, credential: { kind: "headers", headers: { A: "b" } } });
    await vi.waitFor(() => expect(statuses(h).at(-1)).toBe("github:unlinked"));
    expect(h.registry.approvals.size).toBe(0);
    expect(h.credentials.entries.size).toBe(0);
  });

  it("échec de la saisie locale : unlinked, message générique", async () => {
    const h = createToolHarness();
    h.core.linkTool.execute(stdioRef(), ORIGIN);
    h.consent.fail(new Error("terminal fermé"));
    await vi.waitFor(() => expect(statuses(h).at(-1)).toBe("github:unlinked"));
    expect(h.registry.approvals.size).toBe(0);
  });

  it("échec d'enregistrement : unlinked, rien d'autorisé, aucun secret dans le journal ni les événements", async () => {
    const h = createToolHarness();
    h.credentials.failOnSet = new Error(`écriture impossible ${SECRET}`);
    h.core.linkTool.execute(remoteRef(), ORIGIN);
    await settle();
    h.consent.answer({
      approved: true,
      credential: { kind: "headers", headers: { Authorization: `Bearer ${SECRET}` } },
    });
    await vi.waitFor(() => expect(statuses(h).at(-1)).toBe("slack:unlinked"));
    expect(h.registry.approvals.size).toBe(0);
    expect(JSON.stringify(h.publisher.events)).not.toContain(SECRET);
    expect(JSON.stringify([h.logger.infos, h.logger.errors])).not.toContain(SECRET);
  });

  it("arrêt du bridge : la demande en cours est refusée", async () => {
    const h = createToolHarness();
    h.core.linkTool.execute(stdioRef(), ORIGIN);
    h.core.abort();
    await vi.waitFor(() => expect(statuses(h).at(-1)).toBe("github:unlinked"));
    expect(h.registry.approvals.size).toBe(0);
  });

  it("aucun secret dans les événements après une liaison réussie", async () => {
    const h = createToolHarness();
    h.core.linkTool.execute(remoteRef(), ORIGIN);
    await settle();
    h.consent.answer({
      approved: true,
      credential: { kind: "headers", headers: { Authorization: `Bearer ${SECRET}` } },
    });
    await vi.waitFor(() => expect(statuses(h).at(-1)).toBe("slack:linked"));
    expect(JSON.stringify(h.publisher.events)).not.toContain(SECRET);
    expect(JSON.stringify(h.logger)).not.toContain(SECRET);
  });
});

function expectedFingerprint(h: ReturnType<typeof createToolHarness>, ref = stdioRef()): string {
  const inspection = h.core.inspector.inspect(ref);
  if (inspection.outcome !== "ready") throw new Error("attendu : ready");
  return inspection.fingerprint;
}
