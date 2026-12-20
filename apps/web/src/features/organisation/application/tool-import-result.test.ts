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
