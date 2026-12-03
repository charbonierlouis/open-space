import {
  MAX_STEP_VERDICT_COMMENT_LENGTH,
  MISSING_VERDICT_COMMENT,
} from "@open-space/shared/domain";
import { describe, expect, it } from "vitest";
import { missingVerdict, validateStepVerdict, VERDICT_TOOL_NAME } from "./step-verdict";

describe("validateStepVerdict", () => {
  it("accepte un verdict ok, commentaire rogné", () => {
    expect(validateStepVerdict({ verdict: "ok", comment: "  Tout est bon.  " })).toEqual({
      ok: true,
      verdict: { outcome: "ok", comment: "Tout est bon.", missing: false },
    });
  });

  it("accepte un verdict ko (missing false)", () => {
    expect(validateStepVerdict({ verdict: "ko", comment: "Corrige le test." })).toEqual({
      ok: true,
      verdict: { outcome: "ko", comment: "Corrige le test.", missing: false },
    });
  });

  it("normalise \\r\\n en \\n, conserve \\n, neutralise les autres contrôles et bidi", () => {
    const result = validateStepVerdict({ verdict: "ko", comment: "a\r\nb\nc\rd\u202ee\u0000" });
    expect(result).toMatchObject({
      ok: true,
      verdict: { comment: "a\nb\nc[U+000D]d[U+202E]e[U+0000]" },
    });
  });

  it("refuse un commentaire vide ou blanc, sans reprendre le texte", () => {
    for (const comment of ["", "   \n "]) {
      const result = validateStepVerdict({ verdict: "ok", comment });
      expect(result.ok).toBe(false);
    }
  });

  it("borne le commentaire APRÈS neutralisation, sans troncature", () => {
    const max = MAX_STEP_VERDICT_COMMENT_LENGTH;
    expect(validateStepVerdict({ verdict: "ok", comment: "x".repeat(max) }).ok).toBe(true);
    expect(validateStepVerdict({ verdict: "ok", comment: "x".repeat(max + 1) }).ok).toBe(false);
    // 1000 caractères de contrôle → 1000 × 8 caractères neutralisés : dépasse la borne.
    expect(validateStepVerdict({ verdict: "ok", comment: "\u0001".repeat(1000) }).ok).toBe(false);
  });

  it("refuse une issue inconnue ou absente", () => {
    for (const verdict of ["OK", "maybe", "", undefined, 1, null]) {
      expect(validateStepVerdict({ verdict, comment: "x" }).ok).toBe(false);
    }
  });

  it("refuse un commentaire non-chaîne et une entrée qui n'est pas un objet", () => {
    expect(validateStepVerdict({ verdict: "ok", comment: 42 }).ok).toBe(false);
    for (const raw of [null, undefined, "ok", 3, [], ["ok"]]) {
      expect(validateStepVerdict(raw).ok).toBe(false);
    }
  });

  it("le message de refus est en français et ne reprend pas le texte de l'agent", () => {
    const result = validateStepVerdict({ verdict: "SECRET-ISSUE", comment: "x" });
    expect(result).toMatchObject({ ok: false });
    if (!result.ok) {
      expect(result.message).not.toContain("SECRET-ISSUE");
      expect(result.message).toContain("verdict");
    }
  });
});

describe("missingVerdict", () => {
  it("est un KO manquant", () => {
    expect(missingVerdict()).toEqual({
      outcome: "ko",
      comment: MISSING_VERDICT_COMMENT,
      missing: true,
    });
  });
});

describe("VERDICT_TOOL_NAME", () => {
  it("est le nom MCP complet de l'outil", () => {
    expect(VERDICT_TOOL_NAME).toBe("mcp__open_space__submit_verdict");
  });
});
