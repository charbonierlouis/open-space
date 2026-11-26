import { describe, expect, it } from "vitest";
import {
  ACTION_BAR_BOTTOM,
  ACTION_BAR_HEIGHT,
  ACTION_BAR_WIDTH,
  CAMERA_WIDTH,
  DRAWER_EDGE,
  DRAWER_SHEET_QUERY,
  DRAWER_SIDE_MIN_WIDTH,
  DRAWER_WIDTH,
  closesDrawerOnViewPost,
  drawerMode,
  drawerModeSwitch,
  sideLayout,
} from "./drawer-layout";

describe("mode du tiroir : latéral ou feuille modale", () => {
  it("est une feuille modale sous le seuil où la barre d'actions ne tient plus à côté du tiroir", () => {
    expect(drawerMode(DRAWER_SIDE_MIN_WIDTH - 1)).toBe("sheet");
    expect(drawerMode(390)).toBe("sheet");
    expect(drawerMode(640)).toBe("sheet");
    expect(drawerMode(DRAWER_SIDE_MIN_WIDTH)).toBe("side");
    expect(drawerMode(1280)).toBe("side");
  });

  it("la requête média est celle du mode (un seul seuil)", () => {
    expect(DRAWER_SHEET_QUERY).toBe(`(max-width: ${DRAWER_SIDE_MIN_WIDTH - 1}px)`);
  });

  it("le seuil laisse la barre d'actions tenir dans l'espace libre, marges comprises", () => {
    const free = DRAWER_SIDE_MIN_WIDTH - DRAWER_WIDTH - 2 * DRAWER_EDGE;
    expect(free).toBeGreaterThanOrEqual(ACTION_BAR_WIDTH + 2 * 24);
  });
});

describe("agencement avec le tiroir latéral ouvert", () => {
  it("n'existe pas en mode feuille", () => {
    expect(sideLayout(640)).toBeNull();
    expect(sideLayout(390)).toBeNull();
  });

  it.each([820, 1024, 1280, 1920])(
    "à %i px : barre centrée à gauche du tiroir, caméra au-dessus de la barre, sans chevauchement",
    (width) => {
      const layout = sideLayout(width);
      if (layout === null) throw new Error("mode latéral attendu");
      const drawerLeft = width - DRAWER_EDGE - DRAWER_WIDTH;
      const bar = {
        left: layout.barCenterX - ACTION_BAR_WIDTH / 2,
        right: layout.barCenterX + ACTION_BAR_WIDTH / 2,
        top: ACTION_BAR_BOTTOM + ACTION_BAR_HEIGHT,
      };
      expect(bar.left).toBeGreaterThanOrEqual(0);
      expect(bar.right).toBeLessThanOrEqual(drawerLeft);
      // Centrée dans l'espace libre (entre le bord gauche et le tiroir).
      expect(layout.barCenterX).toBeCloseTo((drawerLeft - DRAWER_EDGE) / 2, 5);
      const camera = {
        right: width - layout.cameraRight,
        left: width - layout.cameraRight - CAMERA_WIDTH,
      };
      expect(camera.right).toBeLessThanOrEqual(drawerLeft);
      expect(camera.left).toBeGreaterThanOrEqual(0);
      // Au-dessus de la barre : pas de chevauchement vertical.
      expect(layout.cameraBottom).toBeGreaterThanOrEqual(bar.top);
    },
  );

  it("la pilule du bureau ciblé reste à gauche du tiroir", () => {
    const layout = sideLayout(1024);
    if (layout === null) throw new Error("mode latéral attendu");
    const drawerLeft = 1024 - DRAWER_EDGE - DRAWER_WIDTH;
    expect(24 + layout.pillMaxWidth).toBeLessThanOrEqual(drawerLeft);
  });
});

describe("changement de largeur pendant que le tiroir est ouvert", () => {
  it("ne fait rien tant que le mode voulu est le mode courant", () => {
    expect(drawerModeSwitch("side", false)).toBeNull();
    expect(drawerModeSwitch("sheet", true)).toBeNull();
  });

  it("bascule vers la feuille modale quand la requête devient vraie, et inversement", () => {
    expect(drawerModeSwitch("side", true)).toBe("sheet");
    expect(drawerModeSwitch("sheet", false)).toBe("side");
  });
});

describe("« Voir son poste »", () => {
  it("ferme le tiroir en feuille modale (elle cache la scène), le laisse ouvert en mode latéral", () => {
    expect(closesDrawerOnViewPost("sheet")).toBe(true);
    expect(closesDrawerOnViewPost("side")).toBe(false);
  });
});
