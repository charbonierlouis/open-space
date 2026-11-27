import { describe, expect, it, vi } from "vitest";
import { ConsolePairingCodeDisplay } from "./console-pairing-code-display";

const MINUTE = 60_000;

function setup(now = Date.UTC(2026, 0, 1, 12, 0)) {
  const lines: string[] = [];
  const display = new ConsolePairingCodeDisplay({ print: (l) => lines.push(l), now: () => now });
  return { lines, display };
}

describe("ConsolePairingCodeDisplay", () => {
  it("le premier code est affiché sous l'en-tête de démarrage, coupé en deux (K7M-4QX)", () => {
    const { lines, display } = setup();
    display.show({ code: "K7M4QX", expiresAt: 0 });
    expect(lines).toEqual([
      "Code d'appairage (à saisir dans l'app, valable 10 min, usage unique) :",
      "  K7M-4QX",
    ]);
  });

  it("les codes suivants tiennent sur une ligne, avec l'heure d'expiration HH:MM", () => {
    const { lines, display } = setup();
    display.show({ code: "K7M4QX", expiresAt: 0 });
    lines.length = 0;
    const expiresAt = new Date(2026, 0, 1, 9, 5).getTime();
    display.show({ code: "AB2CD3", expiresAt });
    expect(lines).toEqual(["Nouveau code d'appairage : AB2-CD3 (valable jusqu'à 09:05)"]);
  });

  it("annonce le verrouillage en minutes, arrondies au-dessus", () => {
    const now = 1_000_000;
    const { lines, display } = setup(now);
    display.showLocked(now + 2 * MINUTE);
    display.showLocked(now + 90_000);
    expect(lines).toEqual([
      "Trop d'essais de code : nouveau code dans 2 min.",
      "Trop d'essais de code : nouveau code dans 2 min.",
    ]);
  });
});

describe("ConsolePairingCodeDisplay (sortie par défaut)", () => {
  it("écrit sur la sortie standard du terminal, sans passer par aucun Logger", () => {
    const written: string[] = [];
    const spy = vi.spyOn(process.stdout, "write").mockImplementation(((
      chunk: string | Uint8Array,
    ) => {
      written.push(String(chunk));
      return true;
    }) as typeof process.stdout.write);
    try {
      new ConsolePairingCodeDisplay({ now: () => 0 }).show({ code: "K7M4QX", expiresAt: 0 });
    } finally {
      spy.mockRestore();
    }
    expect(written.join("")).toContain("  K7M-4QX\n");
  });
});
