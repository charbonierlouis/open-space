import { describe, expect, it } from "vitest";
import {
  environmentCredential,
  headerCredential,
  MAX_ENVIRONMENT_VARIABLES,
} from "./consent";

describe("point d'entrée « consent » (coque de bureau, #156)", () => {
  it("expose les règles de validation des identifiants du domaine", () => {
    expect(headerCredential(undefined, "abc")).toEqual({
      ok: true,
      credential: { kind: "headers", headers: { Authorization: "Bearer abc" } },
    });
    expect(environmentCredential([["1BAD", "x"]]).ok).toBe(false);
  });

  it("borne le nombre de variables d'environnement comme le terminal", () => {
    expect(MAX_ENVIRONMENT_VARIABLES).toBe(10);
  });
});
