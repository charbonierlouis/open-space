import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { AGENT_COLORS } from "../domain/agent-palette";
import { agentFixture, officeFixture } from "../../../testing/organisation-fixtures";
import {
  CHOOSE_PROJECT_LABEL,
  avatarBackground,
  chooseProjectView,
  seatsLabel,
  toOfficeCards,
} from "./office-cards-view";

describe("seatsLabel", () => {
  it("écrit « N / M postes »", () => {
    expect(seatsLabel(2, 4)).toBe("2 / 4 postes");
    expect(seatsLabel(0, 3)).toBe("0 / 3 postes");
  });
});

describe("avatarBackground : fond pastel de la couleur de l'agent", () => {
  it("mélange la couleur avec du blanc", () => {
    expect(avatarBackground("#000000")).toBe("#d9d9d9");
    expect(avatarBackground("#ffffff")).toBe("#ffffff");
  });

  it("garde le format #rrggbb", () => {
    expect(avatarBackground("#4f46e5")).toMatch(/^#[0-9a-f]{6}$/);
  });
});

describe("toOfficeCards : un résumé par bureau", () => {
  const studio = officeFixture({ id: "a", name: "Studio", workingDirectory: "apps/web", seats: 4 });
  const data = officeFixture({
    id: "b",
    name: "Data",
    workingDirectory: "data",
    seats: 3,
    ambiance: "gaming",
    slot: { x: 1, y: 0 },
  });
  const ada = agentFixture({
    id: "1",
    name: "ada",
    officeId: "a",
    appearance: { color: "#aabbcc" },
  });
  const bob = agentFixture({
    id: "2",
    name: "Bob",
    officeId: "a",
    appearance: { color: "#112233" },
  });

  it("reprend nom, projet, ambiance et postes, dans l'ordre des bureaux", () => {
    const cards = toOfficeCards([studio, data], { a: [ada, bob], b: [] });
    expect(cards.map((card) => card.name)).toEqual(["Studio", "Data"]);
    expect(cards[0]).toMatchObject({
      id: "a",
      project: "apps/web",
      ambiance: "light_wood",
      seats: 4,
      seatsLabel: "2 / 4 postes",
    });
    expect(cards[1]).toMatchObject({ ambiance: "gaming", seatsLabel: "0 / 3 postes" });
  });

  it("donne à chaque agent une initiale en majuscule et un fond pastel de sa couleur", () => {
    const [card] = toOfficeCards([studio], { a: [ada, bob] });
    expect(card?.avatars).toEqual([
      {
        id: "1",
        name: "ada",
        initial: "A",
        background: avatarBackground("#aabbcc"),
      },
      {
        id: "2",
        name: "Bob",
        initial: "B",
        background: avatarBackground("#112233"),
      },
    ]);
  });

  it("n'invente ni activité ni « au travail » : aucun champ de ce genre", () => {
    const [card] = toOfficeCards([studio], { a: [ada] });
    expect(Object.keys(card ?? {}).join(" ")).not.toMatch(/work|travail|activity/i);
  });

  it("autorise la fermeture d'un bureau sans agent seulement", () => {
    const cards = toOfficeCards([studio, data], { a: [ada], b: [] });
    expect(cards.map((card) => card.canClose)).toEqual([false, true]);
  });

  it("traite l'absence d'entrée dans l'effectif comme un bureau vide", () => {
    const [card] = toOfficeCards([studio], {});
    expect(card).toMatchObject({ avatars: [], seatsLabel: "0 / 4 postes", canClose: true });
  });
});

describe("toOfficeCards : bureau du CEO (#87)", () => {
  const ceo = officeFixture({ id: "ceo", kind: "ceo", workingDirectory: "", seats: 6 });
  const ceoAgent = agentFixture({ id: "c", kind: "ceo", officeId: "ceo" });

  it("le bureau du CEO n'est ni modifiable ni fermable, un bureau standard l'est", () => {
    const [card, standard] = toOfficeCards([ceo, officeFixture({ id: "s" })], {
      ceo: [ceoAgent],
    });
    expect(card).toMatchObject({ kind: "ceo", editable: false, canClose: false });
    expect(standard).toMatchObject({ kind: "standard", editable: true });
  });
});

describe("bureau sans projet : « Choisir un projet » (#138)", () => {
  const empty = officeFixture({ id: "e", name: "Réseaux", workingDirectory: "" });
  const ceo = officeFixture({ id: "c", kind: "ceo", name: "CEO", workingDirectory: "" });
  const withProject = officeFixture({ id: "p", name: "Blog", workingDirectory: "blog" });

  it("un bureau standard sans projet propose de choisir un projet", () => {
    const [card] = toOfficeCards([empty], {});
    expect(card?.needsProject).toBe(true);
    expect(CHOOSE_PROJECT_LABEL).toBe("Choisir un projet");
  });

  it("un bureau avec projet ne le propose pas", () => {
    expect(toOfficeCards([withProject], {})[0]?.needsProject).toBe(false);
  });

  it("le bureau du CEO (sans projet par nature) ne le propose jamais", () => {
    expect(toOfficeCards([ceo], {})[0]?.needsProject).toBe(false);
  });

  it("projectLine : le projet, le libellé du CEO, ou rien pour un standard sans projet (sans doublon)", () => {
    expect(toOfficeCards([withProject], {})[0]?.projectLine).toBe("blog");
    expect(toOfficeCards([ceo], {})[0]?.projectLine).toBe("Bureau du CEO : aucun projet");
    expect(toOfficeCards([empty], {})[0]?.projectLine).toBeNull();
  });

  it("bridge relié : le choix du projet est possible, sans mise en garde", () => {
    expect(chooseProjectView({ linked: true })).toEqual({ canChoose: true, explanation: null });
  });

  it("bridge non relié : explique qu'il faut relier l'ordinateur pour choisir un dossier", () => {
    const view = chooseProjectView({ linked: false });
    expect(view.canChoose).toBe(false);
    expect(view.explanation).toBe(
      "Reliez votre ordinateur pour choisir un dossier : le projet se choisit depuis ses dossiers.",
    );
  });
});

describe("avatarBackground sous le thème sombre", () => {
  // L'initiale est écrite en `text-night` sur la pastille : contraste AA pour chaque couleur d'agent.
  const night = /--color-night:\s*(#[0-9a-f]{6})/i.exec(
    readFileSync(new URL("../../../app/globals.css", import.meta.url), "utf8"),
  )?.[1];
  const luminance = (hex: string) => {
    const [r = 0, g = 0, b = 0] = [1, 3, 5].map((start) => {
      const channel = parseInt(hex.slice(start, start + 2), 16) / 255;
      return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };

  it.each(AGENT_COLORS)("l'initiale reste lisible sur la pastille %s", (color) => {
    expect(night).toBeDefined();
    const ratio =
      (luminance(avatarBackground(color)) + 0.05) / (luminance(night ?? "#000000") + 0.05);
    expect(ratio).toBeGreaterThanOrEqual(4.5);
  });
});

describe("toOfficeCards : consignes (#445)", () => {
  it("compte les consignes du bureau", () => {
    const [card] = toOfficeCards([officeFixture({ guidelines: [{ id: "g1", text: "TDD" }] })], {});
    expect(card?.guidelineCount).toBe(1);
  });
});
