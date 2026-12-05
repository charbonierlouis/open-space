import type { Credential, LinkPrompt } from "open-space-bridge/consent";
import { describe, expect, it } from "vitest";
import type { ConsentCredential, ConsentPrompt } from "../application/ports/consent-presenter";

// Vérifié à la compilation (`pnpm typecheck`) : les copies de la coque (la couche application
// n'importe pas le bridge) ne doivent jamais dériver des types du bridge.
type Equal<A, B> =
  (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;
const assertTrue = <T extends true>(_value: T) => {};

describe("types de l'accord local de la coque", () => {
  it("ConsentPrompt et ConsentCredential sont identiques à LinkPrompt et Credential du bridge", () => {
    assertTrue<Equal<ConsentPrompt, LinkPrompt>>(true);
    assertTrue<Equal<ConsentCredential, Credential>>(true);
    expect(true).toBe(true);
  });
});
