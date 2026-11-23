import { describe, expect, it } from "vitest";
import { errorMessage } from "./errors";

describe("errorMessage", () => {
  it("renvoie le message d'une Error, ou la valeur convertie en texte", () => {
    expect(errorMessage(new Error("boum"))).toBe("boum");
    expect(errorMessage("texte")).toBe("texte");
    expect(errorMessage(12)).toBe("12");
    expect(errorMessage(undefined)).toBe("undefined");
  });
});
