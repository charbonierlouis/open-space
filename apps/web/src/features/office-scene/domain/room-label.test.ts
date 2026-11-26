import { describe, expect, it } from "vitest";
import { CELL_DEPTH, CELL_WIDTH } from "./building-grid";
import {
  ACTION_COMPACT_DIAMETER_PX,
  ACTION_LABEL_MARGIN_PX,
  LABEL_MARGIN_PX,
  LABEL_SCREEN_HEIGHT_PX,
  MAX_LABEL_LENGTH,
  actionLabelFits,
  actionLabelMode,
  estimateLabelWidthPx,
  projectedCellWidthPx,
  roomLabelDisplay,
  roomLabelElevation,
  roomLabelHeight,
  roomLabelText,
  roomTitle,
  zoomBucket,
  zoomOfBucket,
} from "./room-label";

describe("roomLabelText", () => {
  it("garde un nom court tel quel, sans espaces superflus", () => {
    expect(roomLabelText("  Marketing ")).toBe("Marketing");
  });

  it("coupe un nom trop long avec une ellipse, sans dépasser MAX_LABEL_LENGTH", () => {
    const text = roomLabelText("x".repeat(100));
    expect([...text]).toHaveLength(MAX_LABEL_LENGTH);
    expect(text.endsWith("…")).toBe(true);
  });

  it("ne coupe pas un caractère composé de deux unités UTF-16 (emoji)", () => {
    const text = roomLabelText("🚀".repeat(100));
    expect([...text].slice(0, -1).every((c) => c === "🚀")).toBe(true);
  });
});

describe("roomLabelHeight (taille à l'écran constante)", () => {
  it("garde la même hauteur en pixels quel que soit le zoom", () => {
    for (const zoom of [8, 50, 160]) {
      expect(roomLabelHeight(zoom) * zoom).toBeCloseTo(LABEL_SCREEN_HEIGHT_PX, 6);
    }
  });

  it("reste lisible mais modeste en pixels", () => {
    expect(LABEL_SCREEN_HEIGHT_PX).toBeGreaterThanOrEqual(20);
    expect(LABEL_SCREEN_HEIGHT_PX).toBeLessThanOrEqual(40);
  });

  it("ne divise pas par zéro avec un zoom nul ou négatif", () => {
    expect(Number.isFinite(roomLabelHeight(0))).toBe(true);
    expect(Number.isFinite(roomLabelHeight(-3))).toBe(true);
  });
});

describe("roomLabelElevation (au-dessus des murs)", () => {
  it("place l'étiquette strictement au-dessus du haut du mur", () => {
    expect(roomLabelElevation(2.8)).toBeGreaterThan(2.8);
    expect(roomLabelElevation(0)).toBeGreaterThan(0);
  });
});

describe("roomTitle (« Nom · n/m »)", () => {
  it("ajoute les postes occupés sur le total", () => {
    expect(roomTitle("Studio Web", 2, 6)).toBe("Studio Web · 2/6");
    expect(roomTitle("  Marketing ", 0, 3)).toBe("Marketing · 0/3");
  });

  it("coupe le nom, jamais le décompte", () => {
    const title = roomTitle("x".repeat(100), 3, 6);
    expect(title.endsWith("… · 3/6")).toBe(true);
    expect([...title.split(" · ")[0]!]).toHaveLength(MAX_LABEL_LENGTH);
  });
});

/** Zoom auquel la cellule projetée fait exactement `widthPx` pixels. */
const zoomForCellWidth = (widthPx: number) => widthPx / projectedCellWidthPx(1);

describe("projectedCellWidthPx (largeur de la cellule à l'écran)", () => {
  it("est proportionnelle au zoom", () => {
    expect(projectedCellWidthPx(20)).toBeCloseTo(2 * projectedCellWidthPx(10), 6);
    expect(projectedCellWidthPx(0)).toBe(0);
  });

  it("est l'écart horizontal entre les étiquettes de deux cellules voisines (le plus étroit des deux axes)", () => {
    expect(projectedCellWidthPx(10)).toBeCloseTo(
      (10 * Math.min(CELL_WIDTH, CELL_DEPTH)) / Math.SQRT2,
      6,
    );
  });
});

describe("estimateLabelWidthPx", () => {
  it("croît avec le nombre de caractères, marges comprises", () => {
    expect(estimateLabelWidthPx("")).toBeGreaterThan(0);
    expect(estimateLabelWidthPx("abcdef")).toBeGreaterThan(estimateLabelWidthPx("abc"));
  });

  it("compte un emoji plus large qu'une lettre", () => {
    expect(estimateLabelWidthPx("🚀")).toBeGreaterThan(estimateLabelWidthPx("a"));
  });
});

describe("roomLabelDisplay (noms lisibles, jamais l'un sur l'autre)", () => {
  const input = (zoom: number, over: Partial<Parameters<typeof roomLabelDisplay>[0]> = {}) => ({
    name: "Marketing",
    occupied: 2,
    seats: 6,
    focused: false,
    zoom,
    ...over,
  });
  const fullWidth = estimateLabelWidthPx("Marketing · 2/6");

  it("assez de place : étiquette complète « Nom · n/m »", () => {
    expect(roomLabelDisplay(input(zoomForCellWidth(fullWidth + LABEL_MARGIN_PX)))).toBe(
      "Marketing · 2/6",
    );
    expect(roomLabelDisplay(input(60))).toBe("Marketing · 2/6");
  });

  it("l'étiquette complète ne tient pas : le nom seul, sans décompte", () => {
    const nameWidth = estimateLabelWidthPx("Marketing");
    const text = roomLabelDisplay(input(zoomForCellWidth(nameWidth + LABEL_MARGIN_PX)));
    expect(text).toBe("Marketing");
  });

  it("le nom ne tient pas non plus : il est tronqué avec « … » à la place disponible", () => {
    const avail = estimateLabelWidthPx("Marke…");
    const zoom = zoomForCellWidth(avail + LABEL_MARGIN_PX);
    const text = roomLabelDisplay(input(zoom));
    expect(text).not.toBeNull();
    expect(text!.endsWith("…")).toBe(true);
    expect("Marketing".startsWith(text!.slice(0, -1))).toBe(true);
    expect(estimateLabelWidthPx(text!) + LABEL_MARGIN_PX).toBeLessThanOrEqual(
      projectedCellWidthPx(zoom) + 1e-9,
    );
    expect(text!.length).toBeGreaterThanOrEqual(4);
  });

  it("même un nom court (4 caractères avec l'ellipse) ne tient pas : étiquette masquée", () => {
    const zoom = zoomForCellWidth(estimateLabelWidthPx("Mar…") + LABEL_MARGIN_PX) * 0.95;
    expect(roomLabelDisplay(input(zoom))).toBeNull();
    expect(roomLabelDisplay(input(1))).toBeNull();
  });

  it("la pièce ciblée garde toujours son étiquette complète, même sans place", () => {
    expect(roomLabelDisplay(input(1, { focused: true }))).toBe("Marketing · 2/6");
    expect(roomLabelDisplay(input(0, { focused: true }))).toBe("Marketing · 2/6");
  });

  it("jamais plus large que la cellule projetée, à aucun zoom (sauf la pièce ciblée)", () => {
    for (const name of ["Ops", "Marketing", "Studio Web", "x".repeat(60), "🚀".repeat(10)]) {
      for (let zoom = 1; zoom <= 80; zoom += 0.5) {
        const text = roomLabelDisplay(input(zoom, { name }));
        if (text === null) continue;
        expect(estimateLabelWidthPx(text) + LABEL_MARGIN_PX).toBeLessThanOrEqual(
          projectedCellWidthPx(zoom) + 1e-9,
        );
      }
    }
  });

  it("devient plus complète quand on zoome (masquée, nom, complète : jamais l'inverse)", () => {
    const rank = (text: string | null) => (text === null ? 0 : text.includes(" · ") ? 2 : 1);
    let previous = 0;
    for (let zoom = 1; zoom <= 80; zoom += 0.5) {
      const current = rank(roomLabelDisplay(input(zoom)));
      expect(current).toBeGreaterThanOrEqual(previous);
      previous = current;
    }
  });
});

describe("bouton « Nouvelle pièce ici »", () => {
  it("actionLabelFits ⇔ la cellule projetée est au moins aussi large que le texte plus la marge", () => {
    const width = 160;
    const zoom = zoomForCellWidth(width + ACTION_LABEL_MARGIN_PX);
    expect(actionLabelFits(zoom, width)).toBe(true);
    expect(actionLabelFits(zoom * 1.5, width)).toBe(true);
    expect(actionLabelFits(zoom * 0.99, width)).toBe(false);
    expect(actionLabelFits(1, width)).toBe(false);
  });

  it("par défaut une pastille ronde compacte d'environ 28 px", () => {
    expect(ACTION_COMPACT_DIAMETER_PX).toBeGreaterThanOrEqual(24);
    expect(ACTION_COMPACT_DIAMETER_PX).toBeLessThanOrEqual(32);
    expect(actionLabelMode({ zoom: 6, hovered: false, labelWidthPx: 160 })).toBe("compact");
  });

  it("le texte complet au survol, même quand il ne tient pas", () => {
    expect(actionLabelMode({ zoom: 6, hovered: true, labelWidthPx: 160 })).toBe("full");
  });

  it("le texte complet aussi quand il tient dans la cellule projetée", () => {
    expect(actionLabelMode({ zoom: 60, hovered: false, labelWidthPx: 160 })).toBe("full");
  });

  it("jamais masqué : un bouton affiché est toujours cliquable, un bouton absent ne l'est pas", () => {
    for (const zoom of [1, 6, 20, 80]) {
      for (const hovered of [false, true]) {
        expect(["compact", "full"]).toContain(
          actionLabelMode({ zoom, hovered, labelWidthPx: 160 }),
        );
      }
    }
  });
});

describe("zoomBucket (état React mis à jour au franchissement d'un seuil seulement)", () => {
  it("deux zooms très proches partagent le seuil, deux zooms éloignés non", () => {
    expect(zoomBucket(20)).toBe(zoomBucket(20.01));
    expect(zoomBucket(20)).not.toBe(zoomBucket(30));
  });

  it("zoomOfBucket redonne le zoom à quelques pour cent près, et reste fini pour un zoom nul", () => {
    for (const zoom of [3, 10, 50, 160]) {
      expect(zoomOfBucket(zoomBucket(zoom)) / zoom).toBeCloseTo(1, 1);
    }
    expect(Number.isFinite(zoomBucket(0))).toBe(true);
    expect(Number.isFinite(zoomBucket(-4))).toBe(true);
  });
});
