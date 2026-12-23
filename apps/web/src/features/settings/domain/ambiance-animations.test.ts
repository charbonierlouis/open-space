import { describe, expect, it } from "vitest";
import { ambianceEnabled } from "./ambiance-animations";

describe("ambianceEnabled : le choix de l'utilisateur et la préférence du système (#245)", () => {
  it("activé tant que l'utilisateur ne l'a pas désactivé et que le système ne dit rien", () => {
    expect(ambianceEnabled({ userChoice: true, systemReducedMotion: false })).toEqual({
      enabled: true,
      lockedBySystem: false,
    });
  });

  it("désactivé par l'utilisateur : le réglage reste modifiable", () => {
    expect(ambianceEnabled({ userChoice: false, systemReducedMotion: false })).toEqual({
      enabled: false,
      lockedBySystem: false,
    });
  });

  it("« moins de mouvement » l'emporte sur les deux choix, et le réglage le signale", () => {
    for (const userChoice of [true, false]) {
      expect(ambianceEnabled({ userChoice, systemReducedMotion: true })).toEqual({
        enabled: false,
        lockedBySystem: true,
      });
    }
  });
});
