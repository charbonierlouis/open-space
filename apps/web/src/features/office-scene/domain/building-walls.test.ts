import { describe, expect, it } from "vitest";
import { computeBuildingWalls } from "./building-walls";

const slot = (x: number, y: number) => ({ x, y });
const backWalls = (slots: { x: number; y: number }[]) =>
  computeBuildingWalls(slots)
    .backWalls.map((w) => `${w.slot.x},${w.slot.y}:${w.side}`)
    .sort();
const partitions = (slots: { x: number; y: number }[]) =>
  computeBuildingWalls(slots)
    .partitions.map((p) => `${p.from.x},${p.from.y}>${p.direction}`)
    .sort();

describe("computeBuildingWalls : murs du fond et cloisons à porte", () => {
  it("aucune pièce : aucun mur", () => {
    expect(computeBuildingWalls([])).toEqual({ backWalls: [], partitions: [] });
  });

  it("pièce seule : un mur au nord et un à l'ouest (les côtés du fond), pas de cloison", () => {
    expect(backWalls([slot(0, 0)])).toEqual(["0,0:north", "0,0:west"]);
    expect(partitions([slot(0, 0)])).toEqual([]);
  });

  it("deux pièces voisines en X : cloison à porte au milieu, mur ouest seulement pour la première", () => {
    const slots = [slot(0, 0), slot(1, 0)];
    expect(partitions(slots)).toEqual(["0,0>east"]);
    expect(backWalls(slots)).toEqual(["0,0:north", "0,0:west", "1,0:north"]);
  });

  it("deux pièces voisines en Z : la pièce de devant n'a plus de mur au nord", () => {
    const slots = [slot(0, 0), slot(0, 1)];
    expect(partitions(slots)).toEqual(["0,0>south"]);
    expect(backWalls(slots)).toEqual(["0,0:north", "0,0:west", "0,1:west"]);
  });

  it("l'ordre de saisie ne change rien", () => {
    expect(backWalls([slot(1, 0), slot(0, 0)])).toEqual(backWalls([slot(0, 0), slot(1, 0)]));
    expect(partitions([slot(1, 0), slot(0, 0)])).toEqual(["0,0>east"]);
  });

  it("en L : chaque côté commun a sa cloison, et seuls les côtés extérieurs du fond ont un mur", () => {
    const slots = [slot(0, 0), slot(1, 0), slot(1, 1)];
    expect(partitions(slots)).toEqual(["0,0>east", "1,0>south"]);
    expect(backWalls(slots)).toEqual(["0,0:north", "0,0:west", "1,0:north", "1,1:west"]);
  });

  it("pièces en diagonale ou séparées (îlots) : aucune cloison, chacune a ses murs", () => {
    const slots = [slot(0, 0), slot(1, 1), slot(5, 5)];
    expect(partitions(slots)).toEqual([]);
    expect(backWalls(slots)).toHaveLength(6);
  });

  it("les côtés avant (sud, est) extérieurs n'ont jamais de mur : on voit dedans", () => {
    for (const wall of computeBuildingWalls([slot(0, 0), slot(1, 0), slot(0, 1)]).backWalls) {
      expect(["north", "west"]).toContain(wall.side);
    }
  });

  it("ignore les doublons", () => {
    expect(backWalls([slot(0, 0), slot(0, 0)])).toEqual(["0,0:north", "0,0:west"]);
  });
});
