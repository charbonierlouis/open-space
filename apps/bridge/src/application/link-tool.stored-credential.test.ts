import { describe, expect, it, vi } from "vitest";
import { credentialKey, type Credential } from "../domain/tools/credential";
import { createToolHarness, remoteRef, settle, stdioRef } from "../testing/tool-harness";

// Un secret rangé par `tools.store_secrets` (#148) ne doit pas être perdu au premier `tool.link` :
// une saisie vide garde la clé déjà rangée pour CET outil et CETTE empreinte.

const ORIGIN = "https://app.example";
const STORED: Credential = { kind: "headers", headers: { Authorization: "Bearer RANGE" } };
const NEW: Credential = { kind: "headers", headers: { Authorization: "Bearer NOUVEAU" } };

function fingerprintOf(h: ReturnType<typeof createToolHarness>, ref = remoteRef()): string {
  const inspection = h.core.inspector.inspect(ref);
  if (inspection.outcome !== "ready") throw new Error("attendu : ready");
  return inspection.fingerprint;
}
const status = (h: ReturnType<typeof createToolHarness>) =>
  h.publisher.ofKind("ToolStatusChanged").at(-1)!.report.status;

describe("LinkTool — clé déjà rangée (#148)", () => {
  it("la demande locale le dit : Entrée pour la garder, ou saisir une nouvelle clé", async () => {
    const h = createToolHarness();
    h.credentials.set(credentialKey("slack", fingerprintOf(h)), STORED);
    h.core.linkTool.execute(remoteRef(), ORIGIN);
    await settle();
    expect(h.consent.asked[0]!.lines.join("\n")).toContain(
      "Une clé est déjà rangée sur cet ordinateur : Entrée pour la garder, ou saisissez-en une nouvelle",
    );
  });

  it("sans clé rangée : aucune mention, comportement de #117 inchangé", async () => {
    const h = createToolHarness();
    h.core.linkTool.execute(remoteRef(), ORIGIN);
    await settle();
    expect(h.consent.asked[0]!.lines.join("\n")).not.toContain("déjà rangée");
    h.consent.answer({ approved: true });
    await vi.waitFor(() => expect(status(h)).toBe("linked"));
    expect(h.credentials.entries.size).toBe(0);
  });

  it("saisie vide : la clé rangée est gardée, et l'outil est relié", async () => {
    const h = createToolHarness();
    const key = credentialKey("slack", fingerprintOf(h));
    h.credentials.set(key, STORED);
    h.core.linkTool.execute(remoteRef(), ORIGIN);
    await settle();
    h.consent.answer({ approved: true });
    await vi.waitFor(() => expect(status(h)).toBe("linked"));
    expect(h.credentials.get(key)).toEqual(STORED);
  });

  it("commande locale : les variables rangées sont gardées de la même façon", async () => {
    const h = createToolHarness();
    const key = credentialKey("github", fingerprintOf(h, stdioRef()));
    const env: Credential = { kind: "env", env: { TOKEN: "RANGE" } };
    h.credentials.set(key, env);
    h.core.linkTool.execute(stdioRef(), ORIGIN);
    h.consent.answer({ approved: true });
    await vi.waitFor(() => expect(status(h)).toBe("linked"));
    expect(h.credentials.get(key)).toEqual(env);
  });

  it("un nouveau secret saisi remplace l'ancien", async () => {
    const h = createToolHarness();
    const key = credentialKey("slack", fingerprintOf(h));
    h.credentials.set(key, STORED);
    h.core.linkTool.execute(remoteRef(), ORIGIN);
    await settle();
    h.consent.answer({ approved: true, credential: NEW });
    await vi.waitFor(() => expect(status(h)).toBe("linked"));
    expect(h.credentials.get(key)).toEqual(NEW);
  });

  it("refus de la liaison : la clé rangée reste en place", async () => {
    const h = createToolHarness();
    const key = credentialKey("slack", fingerprintOf(h));
    h.credentials.set(key, STORED);
    h.core.linkTool.execute(remoteRef(), ORIGIN);
    await settle();
    h.consent.answer({ approved: false });
    await vi.waitFor(() => expect(status(h)).toBe("unlinked"));
    expect(h.credentials.get(key)).toEqual(STORED);
  });

  it("un secret rangé pour une AUTRE empreinte n'est ni proposé ni réutilisé", async () => {
    const h = createToolHarness();
    const other = remoteRef({ url: "https://autre.example/mcp" });
    const otherKey = credentialKey("slack", fingerprintOf(h, other));
    h.credentials.set(otherKey, STORED);
    h.core.linkTool.execute(remoteRef(), ORIGIN);
    await settle();
    expect(h.consent.asked[0]!.lines.join("\n")).not.toContain("déjà rangée");
    h.consent.answer({ approved: true });
    await vi.waitFor(() => expect(status(h)).toBe("linked"));
    expect(h.credentials.get(credentialKey("slack", fingerprintOf(h)))).toBeUndefined();
  });
});
