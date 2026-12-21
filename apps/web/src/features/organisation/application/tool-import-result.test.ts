import { describe, expect, it } from "vitest";
import type { ImportOutcome } from "./import-installed-tools";
import { importResultView } from "./tool-import-result";

const tool = (id: string) => ({ id, kind: "plugin" as const, name: id, path: `plugins/${id}` });

describe("importResultView : résultat de l'import des plugins (#148, #290)", () => {
  it("tout est ajouté : résumé, une ligne par outil, rappel de la liaison", () => {
    const outcome: ImportOutcome = {
      added: [
        { entryId: "e1", tool: tool("a") },
        { entryId: "e2", tool: tool("b") },
      ],
      failed: [],
    };
    expect(importResultView(outcome)).toEqual({
      summary: "2 outils ajoutés",
      rows: [
        { entryId: "e1", name: "a", status: "added", text: "Ajouté" },
        { entryId: "e2", name: "b", status: "added", text: "Ajouté" },
      ],
      partial: false,
      linkNotice:
        "Les plugins importés restent « À relier » : la confirmation locale reste nécessaire sur votre ordinateur.",
    });
  });

  it("un seul outil : le singulier", () => {
    const view = importResultView({ added: [{ entryId: "e1", tool: tool("a") }], failed: [] });
    expect(view.summary).toBe("1 outil ajouté");
  });

  it("refus partiel : le message du refus, résultat partiel", () => {
    const view = importResultView({
      added: [{ entryId: "e1", tool: tool("a") }],
      failed: [{ entryId: "e2", name: "b", message: "Déjà dans l'entreprise." }],
    });
    expect(view).toMatchObject({
      summary: "1 outil ajouté, 1 non ajouté",
      partial: true,
      rows: [
        { status: "added", text: "Ajouté" },
        {
          entryId: "e2",
          name: "b",
          status: "failed",
          text: "Non ajouté : Déjà dans l'entreprise.",
        },
      ],
    });
  });

  it("rien d'ajouté : « Aucun outil ajouté », pas de rappel de liaison", () => {
    const view = importResultView({
      added: [],
      failed: [
        { entryId: "e2", name: "b", message: "x" },
        { entryId: "e3", name: "c", message: "y" },
      ],
    });
    expect(view.summary).toBe("2 non ajoutés");
    expect(view.linkNotice).toBeNull();
    expect(importResultView({ added: [], failed: [] }).summary).toBe("Aucun outil ajouté");
  });

  it("n'évoque plus ni secrets ni coffre local", () => {
    const view = importResultView({ added: [{ entryId: "e1", tool: tool("a") }], failed: [] });
    expect(JSON.stringify(view)).not.toMatch(/secret|coffre/i);
  });
});

describe("importResultView : connecteurs de Claude Desktop (#359)", () => {
  const empty: ImportOutcome = { added: [], failed: [] };

  it("un connecteur ajouté : une ligne, un résumé, pas le rappel des plugins", () => {
    const view = importResultView(empty, [
      { entryId: "yt", name: "youtube", outcome: { ok: true, name: "youtube" } },
    ]);
    expect(view).toEqual({
      summary: "1 connecteur ajouté",
      rows: [{ entryId: "yt", name: "youtube", status: "added", text: "Ajouté à Claude Code" }],
      partial: false,
      linkNotice: null,
    });
  });

  it("plugins et connecteurs : résumé commun, plugins d'abord", () => {
    const view = importResultView({ added: [{ entryId: "e1", tool: tool("a") }], failed: [] }, [
      { entryId: "yt", name: "youtube", outcome: { ok: true, name: "youtube" } },
      { entryId: "sl", name: "slack", outcome: { ok: true, name: "slack" } },
    ]);
    expect(view.summary).toBe("1 outil ajouté, 2 connecteurs ajoutés");
    expect(view.rows.map((r) => r.name)).toEqual(["a", "youtube", "slack"]);
    expect(view.linkNotice).not.toBeNull();
  });

  it.each([
    ["declined", "Refusé sur votre ordinateur", false],
    ["no_local_approval", "Aucun accord possible sur votre ordinateur", false],
    ["timeout", "Accord non donné à temps sur votre ordinateur", false],
    ["changed", "Modifié depuis la recherche : relancez la recherche", true],
    ["unknown_entry", "La liste n'est plus à jour : relancez la recherche", true],
    ["not_importable", "Entrée non importable", false],
    ["program_not_found", "Programme introuvable sur votre ordinateur", false],
    ["already_exists", "Déjà dans Claude Code", false],
    ["binary_not_found", "Claude Code introuvable sur votre ordinateur", false],
    ["failed", "L'ajout a échoué", false],
    ["not_linked", "Ordinateur non relié", false],
    [
      "no_answer",
      "Aucune réponse de l'ordinateur : vérifiez la section Connecteurs de Claude Code",
      false,
    ],
  ] as const)("échec %s : « %s » (relance : %s)", (reason, text, retryable) => {
    const view = importResultView(empty, [
      { entryId: "yt", name: "youtube", outcome: { ok: false, reason } },
    ]);
    expect(view).toMatchObject({
      summary: "1 non ajouté",
      partial: true,
      rows: [{ entryId: "yt", name: "youtube", status: "failed", text: `Non ajouté : ${text}` }],
    });
    expect(view.retryable === true).toBe(retryable);
  });

  it("aucune entrée : « Aucun outil ajouté », comme avant", () => {
    expect(importResultView(empty, []).summary).toBe("Aucun outil ajouté");
  });
});
