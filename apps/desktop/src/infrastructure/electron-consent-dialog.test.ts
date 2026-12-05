import { describe, expect, it } from "vitest";
import type { ConsentPrompt } from "../application/ports/consent-presenter";
import {
  ElectronConsentDialog,
  type ConsentMessageBoxOptions,
  type ParentWindowLike,
} from "./electron-consent-dialog";

const PROMPT: ConsentPrompt = {
  title: "Demande de liaison de l'outil « Acme »",
  lines: ["  Origine : http://localhost:3000", "  Dossier du plugin : /home/ada/plugins/acme"],
  warnings: ["Un plugin peut contenir des hooks."],
  collects: "none",
};

class FakeParent implements ParentWindowLike {
  destroyed = false;
  destroy(): void {
    this.destroyed = true;
  }
  isDestroyed(): boolean {
    return this.destroyed;
  }
}

function setup() {
  const parents: FakeParent[] = [];
  const boxes: Array<{
    parent: ParentWindowLike;
    options: ConsentMessageBoxOptions;
    answer: (response: number) => void;
    fail: (error: Error) => void;
  }> = [];
  let activations = 0;
  const dialog = new ElectronConsentDialog({
    showMessageBox: (parent, options) =>
      new Promise((resolve, reject) => {
        boxes.push({
          parent,
          options,
          answer: (response) => resolve({ response }),
          fail: reject,
        });
      }),
    createParent: () => {
      const parent = new FakeParent();
      parents.push(parent);
      return parent;
    },
    activate: () => void (activations += 1),
  });
  return { dialog, parents, boxes, activations: () => activations };
}

describe("ElectronConsentDialog (boîte native, collects « none »)", () => {
  it("montre le titre, les lignes et les avertissements, « Refuser » par défaut et à l'annulation", () => {
    const { dialog, boxes } = setup();
    void dialog.present(PROMPT, new AbortController().signal);
    const { options } = boxes[0]!;
    expect(options.buttons).toEqual(["Refuser", "Autoriser"]);
    expect(options.defaultId).toBe(0);
    expect(options.cancelId).toBe(0);
    expect(options.noLink).toBe(true);
    expect(options.type).toBe("warning");
    expect(options.message).toBe(PROMPT.title);
    for (const line of PROMPT.lines) expect(options.detail).toContain(line);
    expect(options.detail).toContain("Avertissement : Un plugin peut contenir des hooks.");
  });

  it("sans avertissement, type « question » ; la question de la demande est reprise", () => {
    const { dialog, boxes } = setup();
    void dialog.present(
      { ...PROMPT, warnings: [], question: "Télécharger Chromium ?" },
      new AbortController().signal,
    );
    expect(boxes[0]!.options.type).toBe("question");
    expect(boxes[0]!.options.detail).toContain("Télécharger Chromium ?");
  });

  it("amène l'application au premier plan avant d'afficher la demande", () => {
    const { dialog, activations } = setup();
    void dialog.present(PROMPT, new AbortController().signal);
    expect(activations()).toBe(1);
  });

  it("« Autoriser » vaut accord, sans clé", async () => {
    const { dialog, boxes, parents } = setup();
    const pending = dialog.present(PROMPT, new AbortController().signal);
    boxes[0]!.answer(1);
    await expect(pending).resolves.toEqual({ approved: true });
    expect(parents[0]!.destroyed).toBe(true);
  });

  it.each([[0], [2], [-1]])("le bouton %i vaut refus", async (response) => {
    const { dialog, boxes } = setup();
    const pending = dialog.present(PROMPT, new AbortController().signal);
    boxes[0]!.answer(response);
    await expect(pending).resolves.toEqual({ approved: false });
  });

  it("l'annulation (délai dépassé, arrêt) ferme la boîte : refus aussitôt, fenêtre parente détruite", async () => {
    const { dialog, boxes, parents } = setup();
    const controller = new AbortController();
    const pending = dialog.present(PROMPT, controller.signal);
    controller.abort();
    await expect(pending).resolves.toEqual({ approved: false });
    expect(parents[0]!.destroyed).toBe(true);
    // Une réponse tardive de la boîte ne change rien.
    boxes[0]!.answer(1);
  });

  it("un signal déjà interrompu n'affiche rien", async () => {
    const { dialog, boxes } = setup();
    const controller = new AbortController();
    controller.abort();
    await expect(dialog.present(PROMPT, controller.signal)).resolves.toEqual({ approved: false });
    expect(boxes).toHaveLength(0);
  });

  it("si la boîte échoue, la fenêtre parente est détruite et l'erreur remonte", async () => {
    const { dialog, boxes, parents } = setup();
    const pending = dialog.present(PROMPT, new AbortController().signal);
    boxes[0]!.fail(new Error("échec natif"));
    await expect(pending).rejects.toThrow("échec natif");
    expect(parents[0]!.destroyed).toBe(true);
  });
});
