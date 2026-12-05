import { describe, expect, it } from "vitest";
import { errorMessage } from "./error-message";

describe("errorMessage", () => {
  it("donne le message d'une erreur, ou le texte de toute autre valeur", () => {
    expect(errorMessage(new Error("boum"))).toBe("boum");
    expect(errorMessage("texte")).toBe("texte");
    expect(errorMessage(42)).toBe("42");
  });
});
