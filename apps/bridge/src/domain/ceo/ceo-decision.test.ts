import { describe, expect, it } from "vitest";
import {
  MAX_CEO_REASON_LENGTH,
  MAX_CEO_REFORMULATED_PROMPT_LENGTH,
  MAX_CEO_SUGGESTED_ROLE_LENGTH,
} from "@open-space/shared/domain";
import { neutralizeCeoText, validateCeoDecision } from "./ceo-decision";

const team = ["a1", "a2"];

describe("validateCeoDecision : assign", () => {
  it("accepte un agent de l'équipe avec sa justification", () => {
    expect(
      validateCeoDecision({ kind: "assign", agentId: "a1", reason: " Front. " }, team),
    ).toEqual({
      ok: true,
      decision: { kind: "assign", agentId: "a1", reason: "Front." },
    });
  });

  it("conserve la consigne reformulée, et l'omet si elle est blanche", () => {
    const withPrompt = validateCeoDecision(
      { kind: "assign", agentId: "a2", reason: "ok", reformulatedPrompt: "Fais X\nPuis Y" },
      team,
    );
    expect(withPrompt).toMatchObject({
      ok: true,
      decision: { reformulatedPrompt: "Fais X\nPuis Y" },
    });
    const blank = validateCeoDecision(
      { kind: "assign", agentId: "a2", reason: "ok", reformulatedPrompt: "  " },
      team,
    );
    expect(blank).toEqual({ ok: true, decision: { kind: "assign", agentId: "a2", reason: "ok" } });
  });

  it("ignore les champs d'une autre sorte", () => {
    const result = validateCeoDecision(
      { kind: "assign", agentId: "a1", reason: "ok", suggestedRole: "Designer" },
      team,
    );
    expect(result).toEqual({ ok: true, decision: { kind: "assign", agentId: "a1", reason: "ok" } });
  });

  it("refuse un agent absent de l'équipe (jamais inventé)", () => {
    expect(validateCeoDecision({ kind: "assign", agentId: "zz", reason: "ok" }, team).ok).toBe(
      false,
    );
    expect(validateCeoDecision({ kind: "assign", agentId: "a1", reason: "ok" }, []).ok).toBe(false);
  });

  it("refuse un agentId absent, vide ou non textuel", () => {
    for (const agentId of [undefined, "", 3, null]) {
      expect(validateCeoDecision({ kind: "assign", agentId, reason: "ok" }, team).ok).toBe(false);
    }
  });

  it("refuse une consigne reformulée non textuelle ou trop longue (sans troncature)", () => {
    const base = { kind: "assign", agentId: "a1", reason: "ok" };
    expect(validateCeoDecision({ ...base, reformulatedPrompt: 3 }, team).ok).toBe(false);
    const tooLong = "x".repeat(MAX_CEO_REFORMULATED_PROMPT_LENGTH + 1);
    expect(validateCeoDecision({ ...base, reformulatedPrompt: tooLong }, team).ok).toBe(false);
    const max = "x".repeat(MAX_CEO_REFORMULATED_PROMPT_LENGTH);
    expect(validateCeoDecision({ ...base, reformulatedPrompt: max }, team).ok).toBe(true);
  });
});

describe("validateCeoDecision : hire", () => {
  it("accepte un rôle à embaucher, même avec une équipe vide", () => {
    expect(
      validateCeoDecision(
        { kind: "hire", suggestedRole: "Designer UI", reason: "Aucun profil" },
        [],
      ),
    ).toEqual({
      ok: true,
      decision: { kind: "hire", suggestedRole: "Designer UI", reason: "Aucun profil" },
    });
  });

  it("refuse un rôle vide, blanc, non textuel ou trop long", () => {
    for (const suggestedRole of [undefined, "", "   ", 4]) {
      expect(validateCeoDecision({ kind: "hire", suggestedRole, reason: "ok" }, team).ok).toBe(
        false,
      );
    }
    const tooLong = "r".repeat(MAX_CEO_SUGGESTED_ROLE_LENGTH + 1);
    expect(
      validateCeoDecision({ kind: "hire", suggestedRole: tooLong, reason: "ok" }, team).ok,
    ).toBe(false);
    const max = "r".repeat(MAX_CEO_SUGGESTED_ROLE_LENGTH);
    expect(validateCeoDecision({ kind: "hire", suggestedRole: max, reason: "ok" }, team).ok).toBe(
      true,
    );
  });
});

describe("validateCeoDecision : forme et justification", () => {
  it("refuse tout ce qui n'est pas un objet de sorte connue", () => {
    for (const raw of [undefined, null, "assign", 3, [], {}, { kind: "fire", reason: "ok" }]) {
      expect(validateCeoDecision(raw, team).ok).toBe(false);
    }
  });

  it("refuse une justification vide, blanche, non textuelle ou trop longue", () => {
    for (const reason of [undefined, "", "  \n ", 1]) {
      expect(validateCeoDecision({ kind: "assign", agentId: "a1", reason }, team).ok).toBe(false);
    }
    const tooLong = "j".repeat(MAX_CEO_REASON_LENGTH + 1);
    expect(validateCeoDecision({ kind: "assign", agentId: "a1", reason: tooLong }, team).ok).toBe(
      false,
    );
    const max = "j".repeat(MAX_CEO_REASON_LENGTH);
    expect(validateCeoDecision({ kind: "assign", agentId: "a1", reason: max }, team).ok).toBe(true);
  });

  it("neutralise les caractères de contrôle et de direction de la justification et du rôle", () => {
    const result = validateCeoDecision(
      { kind: "hire", suggestedRole: "Dév\u202eelbaT", reason: "a\u0000b\u200fc" },
      team,
    );
    expect(result).toEqual({
      ok: true,
      decision: { kind: "hire", suggestedRole: "Dév[U+202E]elbaT", reason: "a[U+0000]b[U+200F]c" },
    });
  });

  it("borne le texte neutralisé, celui qui est réellement émis", () => {
    const reason = "\u0007".repeat(Math.floor(MAX_CEO_REASON_LENGTH / 8) + 1);
    expect(validateCeoDecision({ kind: "assign", agentId: "a1", reason }, team).ok).toBe(false);
  });

  it("le message de refus ne reprend pas la réponse brute", () => {
    const result = validateCeoDecision({ kind: "assign", agentId: "SECRET", reason: "ok" }, team);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.message).not.toContain("SECRET");
  });
});

describe("neutralizeCeoText", () => {
  it("garde les retours à la ligne ordinaires comme des caractères de contrôle (une ligne)", () => {
    expect(neutralizeCeoText("a\nb\tc\u2028")).toBe("a[U+000A]b[U+0009]c[U+2028]");
  });
  it("laisse le texte ordinaire intact", () => {
    expect(neutralizeCeoText("Écrire des tests 🚀")).toBe("Écrire des tests 🚀");
  });
});

describe("validateCeoDecision : texte réservé", () => {
  // Copie volontaire de USER_CHOICE_REASON (apps/web) : l'app l'affiche comme « choix de l'utilisateur ».
  const reserved = "Choix de l'utilisateur, à la place de la proposition du CEO.";

  it("refuse une justification égale au texte réservé (assign et hire), même rognée", () => {
    for (const reason of [reserved, `  ${reserved}  `]) {
      expect(validateCeoDecision({ kind: "assign", agentId: "a1", reason }, team)).toMatchObject({
        ok: false,
      });
      expect(
        validateCeoDecision({ kind: "hire", suggestedRole: "Designer", reason }, team),
      ).toMatchObject({ ok: false });
    }
  });

  it("accepte une justification qui contient seulement ce texte", () => {
    expect(
      validateCeoDecision({ kind: "assign", agentId: "a1", reason: `${reserved} Et alors.` }, team),
    ).toMatchObject({ ok: true });
  });
});
