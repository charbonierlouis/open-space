import { describe, expect, it } from "vitest";
import type { PlacedCharacter } from "../domain/characters";
import { buildCharacterPrimitives } from "./character-primitives";

const character = (agentId: string, color: string, rotationY = 0): PlacedCharacter => ({
  agentId,
  color,
  hairColor: "#2b1d14",
  pivot: { x: 4, y: 0.54, z: 5 },
  rotationY,
});

describe("buildCharacterPrimitives : personnages simples", () => {
  const parts = buildCharacterPrimitives([character("a", "#e11d48")]);
  const named = (part: string) => parts.filter((p) => p.part === part);

  it("tête (sphère), cheveux (demi-sphère sombre), corps et bras à la couleur de l'agent", () => {
    expect(named("head")[0]!.shape).toBe("sphere");
    expect(named("hair")[0]!.shape).toBe("hemisphere");
    expect(named("hair")[0]!.color).toBe("#2b1d14");
    expect(named("torso")[0]!.color).toBe("#e11d48");
    expect(named("arm").every((p) => p.color === "#e11d48")).toBe(true);
    expect(named("arm")).toHaveLength(2);
    expect(named("leg").length).toBeGreaterThanOrEqual(2);
  });

  it("chaque pièce garde l'agent auquel elle appartient (prêt pour les animations de #8)", () => {
    const two = buildCharacterPrimitives([character("a", "#111111"), character("b", "#222222")]);
    expect(new Set(two.map((p) => p.owner))).toEqual(new Set(["a", "b"]));
    const firstB = two.findIndex((p) => p.owner === "b");
    expect(two.slice(0, firstB).every((p) => p.owner === "a")).toBe(true);
    expect(two.slice(firstB).every((p) => p.owner === "b")).toBe(true);
  });

  it("est assis : tête au-dessus de l'assise, jambes vers l'avant (-Z), tout près du pivot", () => {
    const head = named("head")[0]!;
    expect(head.position[1]).toBeGreaterThan(0.54 + 0.5);
    for (const leg of named("leg").slice(0, 2)) expect(leg.position[2]).toBeLessThan(5);
    for (const p of parts) {
      expect(Math.hypot(p.position[0] - 4, p.position[2] - 5)).toBeLessThan(0.9);
      expect(p.position[1] - p.size[1] / 2).toBeGreaterThanOrEqual(-1e-9);
    }
  });

  it("tourne avec le poste : face à l'autre côté après un demi-tour", () => {
    const turned = buildCharacterPrimitives([character("a", "#e11d48", Math.PI)]);
    const leg = parts.find((p) => p.part === "leg")!;
    const legTurned = turned.find((p) => p.part === "leg")!;
    expect(legTurned.position[2] - 5).toBeCloseTo(-(leg.position[2] - 5));
    expect(legTurned.rotationY).toBeCloseTo(Math.PI);
  });

  it("aucun agent : aucune pièce", () => {
    expect(buildCharacterPrimitives([])).toEqual([]);
  });
});
