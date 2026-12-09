import { describe, expect, it } from "vitest";
import { FrameCadence } from "./frame-cadence";

describe("FrameCadence (cadence des images par connexion)", () => {
  it("admet la première image d'une connexion", () => {
    expect(new FrameCadence(8).admit("c1", 1_000)).toBe(true);
  });

  it("saute une image arrivée avant l'intervalle minimal (8 par seconde = 125 ms)", () => {
    const cadence = new FrameCadence(8);
    expect(cadence.admit("c1", 1_000)).toBe(true);
    expect(cadence.admit("c1", 1_124)).toBe(false);
    expect(cadence.admit("c1", 1_125)).toBe(true);
  });

  it("une image sautée ne décale pas la suivante", () => {
    const cadence = new FrameCadence(8);
    cadence.admit("c1", 0);
    cadence.admit("c1", 100);
    expect(cadence.admit("c1", 125)).toBe(true);
  });

  it("ne dépasse jamais la cadence, même avec un flux plus rapide", () => {
    const cadence = new FrameCadence(8);
    let admitted = 0;
    for (let t = 0; t < 1_000; t += 16) if (cadence.admit("c1", t)) admitted += 1;
    expect(admitted).toBeLessThanOrEqual(8);
  });

  it("compte chaque connexion séparément", () => {
    const cadence = new FrameCadence(8);
    expect(cadence.admit("c1", 1_000)).toBe(true);
    expect(cadence.admit("c2", 1_010)).toBe(true);
    expect(cadence.admit("c1", 1_010)).toBe(false);
  });

  it("oublier une connexion lui rend une première image immédiate", () => {
    const cadence = new FrameCadence(8);
    cadence.admit("c1", 1_000);
    cadence.forget("c1");
    expect(cadence.admit("c1", 1_001)).toBe(true);
  });
});
