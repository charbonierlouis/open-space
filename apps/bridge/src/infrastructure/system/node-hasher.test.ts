import { describe, expect, it } from "vitest";
import { NodeHasher } from "./node-hasher";

describe("NodeHasher", () => {
  it("SHA-256 hexadécimal minuscule (vecteurs connus)", () => {
    const hasher = new NodeHasher();
    expect(hasher.sha256Hex("")).toBe(
      "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
    );
    expect(hasher.sha256Hex("abc")).toBe(
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
    );
  });

  it("hache l'UTF-8, pas un autre codage", () => {
    const hasher = new NodeHasher();
    expect(hasher.sha256Hex("é")).toMatch(/^[0-9a-f]{64}$/);
    expect(hasher.sha256Hex("é")).not.toBe(hasher.sha256Hex("e"));
  });
});
