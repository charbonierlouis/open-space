import { describe, expect, it } from "vitest";
import { AMBIANCE_OPTIONS } from "./office-options-view";
import { buildOfficePreview } from "./office-preview-view";

describe("buildOfficePreview : vignette isométrique d'un bureau", () => {
  it("dessine un rond par poste : colorés pour les agents, vides pour les postes libres", () => {
    const preview = buildOfficePreview({
      seats: 4,
      occupantColors: ["#ff0000", "#00ff00"],
      ambiance: "gaming",
    });
    expect(preview.seats).toHaveLength(4);
    expect(preview.seats.map((seat) => seat.color)).toEqual(["#ff0000", "#00ff00", null, null]);
  });

  it("limite les ronds colorés au nombre de postes", () => {
    const preview = buildOfficePreview({
      seats: 3,
      occupantColors: ["#111111", "#222222", "#333333", "#444444"],
      ambiance: "carpet",
    });
    expect(preview.seats).toHaveLength(3);
    expect(preview.seats.every((seat) => seat.color !== null)).toBe(true);
  });

  it("colore le sol selon l'ambiance", () => {
    for (const option of AMBIANCE_OPTIONS) {
      const preview = buildOfficePreview({ seats: 3, occupantColors: [], ambiance: option.id });
      expect(preview.floorColor).toBe(option.floor);
    }
  });

  it("garde chaque poste dans la vignette, sans deux postes superposés", () => {
    for (const seats of [3, 4, 5, 6]) {
      const preview = buildOfficePreview({ seats, occupantColors: [], ambiance: "garden" });
      const keys = new Set(preview.seats.map((seat) => `${seat.cx},${seat.cy}`));
      expect(keys.size).toBe(seats);
      for (const seat of preview.seats) {
        expect(seat.cx).toBeGreaterThan(0);
        expect(seat.cx).toBeLessThan(preview.width);
        expect(seat.cy).toBeGreaterThan(0);
        expect(seat.cy).toBeLessThan(preview.height);
      }
    }
  });

  it("donne les sommets du losange du sol", () => {
    const preview = buildOfficePreview({ seats: 3, occupantColors: [], ambiance: "garden" });
    expect(preview.floorPoints.split(" ")).toHaveLength(4);
  });
});
