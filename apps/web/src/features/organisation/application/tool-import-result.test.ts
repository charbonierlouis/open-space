import { describe, expect, it } from "vitest";
import type { ImportOutcome } from "./import-installed-tools";
import { importResultView } from "./tool-import-result";

const tool = (id: string) => ({ id, kind: "connector" as const, name: id.toUpperCase() });

const outcome = (over: Partial<ImportOutcome> = {}): ImportOutcome => ({
  added: [],
  failed: [],
  secrets: { requested: 0, requestId: null, sent: true },
  ...over,
});

describe("importResultView : issues par entrée (#148)", () => {
  it("liste les ajouts et les échecs, chacun avec son nom", () => {
    const view = importResultView(
      outcome({
        added: [{ entryId: "e1", tool: tool("a") }],
        failed: [{ entryId: "e2", name: "B", message: "Une entreprise a au plus 50 outils." }],
      }),
      null,
    );
    expect(view.summary).toBe("1 outil ajouté, 1 non ajouté");
    expect(view.rows).toEqual([
      { entryId: "e1", name: "A", status: "added", text: "Ajouté", detail: null },
      {
        entryId: "e2",
        name: "B",
        status: "failed",
        text: "Non ajouté : Une entreprise a au plus 50 outils.",
        detail: null,
      },
    ]);
    expect(view.partial).toBe(true);
  });

  it("un import complet n'est pas partiel", () => {
    const view = importResultView(
      outcome({
        added: [
          { entryId: "e1", tool: tool("a") },
          { entryId: "e2", tool: tool("b") },
        ],
      }),
      null,
    );
    expect(view.summary).toBe("2 outils ajoutés");
    expect(view.partial).toBe(false);
  });

  it("rappelle que ranger n'est pas relier", () => {
    const view = importResultView(outcome({ added: [{ entryId: "e1", tool: tool("a") }] }), null);
    expect(view.linkNotice).toContain("À relier");
    expect(view.linkNotice).toContain("confirmation");
  });

  it("pas de rappel quand rien n'est ajouté", () => {
    expect(importResultView(outcome(), null).linkNotice).toBeNull();
  });

  it("rangement en attente de la réponse du bridge", () => {
    const view = importResultView(
      outcome({
        added: [{ entryId: "e1", tool: tool("a") }],
        secrets: { requested: 1, requestId: "r1", sent: true },
      }),
      null,
    );
    expect(view.rows[0]!.detail).toBe("Rangement des secrets en cours…");
    expect(view.secretsPending).toBe(true);
  });

  it("rangement non parti : bridge injoignable", () => {
    const view = importResultView(
      outcome({
        added: [{ entryId: "e1", tool: tool("a") }],
        secrets: { requested: 1, requestId: "r1", sent: false },
      }),
      null,
    );
    expect(view.rows[0]!.detail).toContain("n'ont pas pu être rangés");
    expect(view.secretsPending).toBe(false);
  });

  it.each([
    ["stored", "Secrets rangés dans le coffre local"],
    ["no_secrets", "Aucun secret à ranger"],
    ["unknown_entry", "relancez l'import"],
    ["expired", "relancez l'import"],
    ["source_changed", "a changé"],
    ["not_importable", "non importable"],
    ["invalid_tool_id", "identifiant"],
    ["failed", "Rangement impossible"],
  ])("issue %s affichée par entrée", (code, text) => {
    const view = importResultView(
      outcome({
        added: [
          { entryId: "e1", tool: tool("a") },
          { entryId: "e2", tool: tool("b") },
        ],
        secrets: { requested: 1, requestId: "r1", sent: true },
      }),
      { requestId: "r1", results: [{ entryId: "e1", toolId: "a", outcome: code as "stored" }] },
    );
    expect(view.rows[0]!.detail).toContain(text);
    expect(view.rows[1]!.detail).toBeNull();
    expect(view.secretsPending).toBe(false);
  });

  it("ignore la réponse d'une autre demande", () => {
    const view = importResultView(
      outcome({
        added: [{ entryId: "e1", tool: tool("a") }],
        secrets: { requested: 1, requestId: "r1", sent: true },
      }),
      { requestId: "autre", results: [{ entryId: "e1", toolId: "a", outcome: "stored" }] },
    );
    expect(view.secretsPending).toBe(true);
  });

  it("ne dit jamais « relié » : ranger n'est pas relier", () => {
    const view = importResultView(
      outcome({
        added: [{ entryId: "e1", tool: tool("a") }],
        secrets: { requested: 1, requestId: "r1", sent: true },
      }),
      { requestId: "r1", results: [{ entryId: "e1", toolId: "a", outcome: "stored" }] },
    );
    const text = JSON.stringify(view);
    expect(text).not.toMatch(/Relié\b/);
    expect(view.rows[0]!.detail).toBe(
      "Secrets rangés dans le coffre local : confirmez la liaison sur votre ordinateur",
    );
  });

  it("réponse perdue : relancez l'import, plus d'attente", () => {
    const view = importResultView(
      outcome({
        added: [
          { entryId: "e1", tool: tool("a"), keptSecrets: true },
          { entryId: "e2", tool: tool("b"), keptSecrets: false },
        ],
        secrets: { requested: 1, requestId: "r1", sent: true },
      }),
      null,
      "lost",
    );
    expect(view.secretsPending).toBe(false);
    expect(view.rows[0]!.detail).toBe("Réponse perdue : relancez l'import");
    expect(view.rows[1]!.detail).toBeNull();
  });

  it("rangement refusé par le bridge", () => {
    const view = importResultView(
      outcome({
        added: [{ entryId: "e1", tool: tool("a"), keptSecrets: true }],
        secrets: { requested: 1, requestId: "r1", sent: true },
      }),
      null,
      "refused",
    );
    expect(view.secretsPending).toBe(false);
    expect(view.rows[0]!.detail).toBe("Rangement refusé par le bridge : relancez l'import");
  });
});
