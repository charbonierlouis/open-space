import { describe, expect, it, vi } from "vitest";
import { credentialKey, type Credential } from "../domain/tools/credential";
import { createToolHarness, remoteRef, settle } from "../testing/tool-harness";

// Geste explicite pour effacer une clé rangée au moment de la liaison (#148) : `clearCredential`.

const ORIGIN = "https://app.example";
const STORED: Credential = { kind: "headers", headers: { Authorization: "Bearer RANGE" } };
const status = (h: ReturnType<typeof createToolHarness>) =>
  h.publisher.ofKind("ToolStatusChanged").at(-1)!.report.status;

function keyOf(h: ReturnType<typeof createToolHarness>): string {
  const inspection = h.core.inspector.inspect(remoteRef());
  if (inspection.outcome !== "ready") throw new Error("attendu : ready");
  return credentialKey("slack", inspection.fingerprint);
}

describe("LinkTool — effacer la clé rangée", () => {
  it("clearCredential : la clé rangée de CETTE empreinte est supprimée, l'outil est relié", async () => {
    const h = createToolHarness();
    const key = keyOf(h);
    h.credentials.set(key, STORED);
    h.credentials.set(credentialKey("slack", "autre-empreinte"), STORED);
    h.core.linkTool.execute(remoteRef(), ORIGIN);
    await settle();
    h.consent.answer({ approved: true, clearCredential: true });
    await vi.waitFor(() => expect(status(h)).toBe("linked"));
    expect(h.credentials.get(key)).toBeUndefined();
    expect(h.credentials.get(credentialKey("slack", "autre-empreinte"))).toEqual(STORED);
  });

  it("sans clearCredential, la clé rangée est gardée", async () => {
    const h = createToolHarness();
    const key = keyOf(h);
    h.credentials.set(key, STORED);
    h.core.linkTool.execute(remoteRef(), ORIGIN);
    await settle();
    h.consent.answer({ approved: true });
    await vi.waitFor(() => expect(status(h)).toBe("linked"));
    expect(h.credentials.get(key)).toEqual(STORED);
  });

  it("refus : rien n'est effacé", async () => {
    const h = createToolHarness();
    const key = keyOf(h);
    h.credentials.set(key, STORED);
    h.core.linkTool.execute(remoteRef(), ORIGIN);
    await settle();
    h.consent.answer({ approved: false });
    await vi.waitFor(() => expect(status(h)).toBe("unlinked"));
    expect(h.credentials.get(key)).toEqual(STORED);
  });
});
