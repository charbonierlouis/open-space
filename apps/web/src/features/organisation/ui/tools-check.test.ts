import { describe, expect, it } from "vitest";
import { toolFixture } from "../../../testing/organisation-fixtures";
import { applyToolLinkNotice, EMPTY_TOOL_LINK_STATE } from "./tool-link-state";
import { shouldCheckTools, toolsCheckKey } from "./tools-check";

const docs = toolFixture();
const wiki = toolFixture({ id: "wiki", name: "Wiki", url: "https://wiki.example.com/mcp" });

describe("toolsCheckKey : empreinte stable du catalogue à vérifier", () => {
  it("identique pour un nouveau tableau au même contenu", () => {
    expect(toolsCheckKey([docs, wiki])).toBe(toolsCheckKey([{ ...docs }, { ...wiki }]));
  });

  it("change quand un outil est ajouté, retiré ou modifié", () => {
    const base = toolsCheckKey([docs]);
    expect(toolsCheckKey([docs, wiki])).not.toBe(base);
    expect(toolsCheckKey([])).not.toBe(base);
    expect(toolsCheckKey([{ ...docs, url: "https://autre.example.com/mcp" }])).not.toBe(base);
  });

  it("tient compte du navigateur (#120) mais pas de l'ordre", () => {
    const browser = toolFixture({ id: "nav", kind: "browser", name: "Nav" });
    expect(toolsCheckKey([docs, browser])).not.toBe(toolsCheckKey([docs]));
    expect(toolsCheckKey([docs, browser])).toBe(toolsCheckKey([browser, docs]));
    expect(toolsCheckKey([docs, wiki])).toBe(toolsCheckKey([wiki, docs]));
  });
});

describe("shouldCheckTools : faut-il envoyer tools.check ?", () => {
  const key = toolsCheckKey([docs]);

  it("première vérification à la connexion", () => {
    expect(shouldCheckTools({ previous: null, next: key, connected: true })).toBe(true);
  });

  it("jamais sans bridge relié ni catalogue chargé", () => {
    expect(shouldCheckTools({ previous: null, next: key, connected: false })).toBe(false);
    expect(shouldCheckTools({ previous: null, next: null, connected: true })).toBe(false);
  });

  it("un changement d'état des liaisons ne redéclenche pas de vérification (pas de boucle)", () => {
    const sent = key;
    // La réponse `tools.checked` change l'état, pas le catalogue : même clé.
    applyToolLinkNotice(EMPTY_TOOL_LINK_STATE, {
      type: "checked",
      reports: [{ toolId: "docs", status: "linked" }],
    });
    expect(shouldCheckTools({ previous: sent, next: toolsCheckKey([docs]), connected: true })).toBe(
      false,
    );
  });

  it("un changement de catalogue relance la vérification", () => {
    expect(
      shouldCheckTools({ previous: key, next: toolsCheckKey([docs, wiki]), connected: true }),
    ).toBe(true);
  });

  it("une reconnexion (mémoire remise à zéro) relance la vérification", () => {
    expect(shouldCheckTools({ previous: null, next: key, connected: true })).toBe(true);
  });
});
