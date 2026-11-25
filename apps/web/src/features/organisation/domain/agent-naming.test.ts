import { describe, expect, it } from "vitest";
import { MAX_NAME_LENGTH } from "./entity";
import { uniqueAgentName } from "./agent-naming";

describe("uniqueAgentName", () => {
  it("garde le nom quand il est libre", () => {
    expect(uniqueAgentName("Camille", [])).toBe("Camille");
    expect(uniqueAgentName("Camille", ["Basile"])).toBe("Camille");
  });

  it("numérote à partir de (2) puis cherche le premier numéro libre", () => {
    expect(uniqueAgentName("Camille", ["Camille"])).toBe("Camille (2)");
    expect(uniqueAgentName("Camille", ["Camille", "Camille (2)"])).toBe("Camille (3)");
    expect(uniqueAgentName("Camille", ["Camille", "Camille (3)"])).toBe("Camille (2)");
  });

  it("compare sans tenir compte de la casse ni des espaces autour", () => {
    expect(uniqueAgentName("Camille", [" camille "])).toBe("Camille (2)");
    expect(uniqueAgentName("Camille", ["CAMILLE", "camille (2)"])).toBe("Camille (3)");
  });

  it("compare les noms Unicode après normalisation NFC (é composé ou décomposé)", () => {
    expect(uniqueAgentName("\u00c9lodie", ["E\u0301lodie"])).toBe("\u00c9lodie (2)");
    expect(uniqueAgentName("E\u0301lodie", ["\u00c9lodie", "\u00e9lodie (2)"])).toBe(
      "E\u0301lodie (3)",
    );
  });

  it("rogne le nom de base", () => {
    expect(uniqueAgentName("  Camille ", ["Camille"])).toBe("Camille (2)");
  });

  it("respecte la longueur maximale en coupant le nom de base", () => {
    const long = "x".repeat(MAX_NAME_LENGTH);
    expect(uniqueAgentName(long, [])).toBe(long);
    const second = uniqueAgentName(long, [long]);
    expect(second.length).toBe(MAX_NAME_LENGTH);
    expect(second.endsWith(" (2)")).toBe(true);
    const third = uniqueAgentName(long, [long, second]);
    expect(third.length).toBe(MAX_NAME_LENGTH);
    expect(third.endsWith(" (3)")).toBe(true);
    expect(third).not.toBe(second);
  });

  it("ne coupe pas une paire de substitution (emoji) à la limite et respecte MAX_NAME_LENGTH", () => {
    // « (2) » + espace = 4 unités : la coupe tombe au milieu de l'emoji placé à l'unité 75-76.
    const long = `${"x".repeat(MAX_NAME_LENGTH - 5)}😀yyyy`;
    const second = uniqueAgentName(long, [long]);
    expect(second.length).toBeLessThanOrEqual(MAX_NAME_LENGTH);
    expect(second.endsWith(" (2)")).toBe(true);
    expect(second).not.toMatch(/[\ud800-\udbff](?![\udc00-\udfff])/);
    expect(second).not.toMatch(/(?<![\ud800-\udbff])[\udc00-\udfff]/);
    expect(second.slice(0, -4)).toBe("x".repeat(MAX_NAME_LENGTH - 5));
  });
});
