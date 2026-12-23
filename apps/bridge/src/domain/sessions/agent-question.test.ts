import { MAX_AGENT_QUESTION_LENGTH } from "@open-space/shared/domain";
import { describe, expect, it } from "vitest";
import {
  ASK_USER_TOOL_NAME,
  supportsAgentQuestions,
  validateAgentQuestion,
} from "./agent-question";

describe("validateAgentQuestion (#326)", () => {
  it("accepte une question, rognée, sauts de ligne conservés", () => {
    expect(validateAgentQuestion({ question: "  Quelle base ?\r\nPostgres ou SQLite ? " })).toEqual(
      {
        ok: true,
        question: "Quelle base ?\nPostgres ou SQLite ?",
      },
    );
  });

  it.each([null, undefined, "texte", [], {}, { question: 3 }])(
    "refuse une entrée mal formée : %j",
    (raw) => {
      expect(validateAgentQuestion(raw)).toMatchObject({ ok: false, message: expect.any(String) });
    },
  );

  it.each(["", "   \n "])("refuse une question vide : %j", (question) => {
    expect(validateAgentQuestion({ question })).toMatchObject({
      ok: false,
      message: expect.stringMatching(/vide/),
    });
  });

  it("refuse une question trop longue, sans la couper", () => {
    const max = "x".repeat(MAX_AGENT_QUESTION_LENGTH);
    expect(validateAgentQuestion({ question: max })).toEqual({ ok: true, question: max });
    expect(validateAgentQuestion({ question: `${max}x` })).toMatchObject({
      ok: false,
      message: expect.stringContaining(String(MAX_AGENT_QUESTION_LENGTH)),
    });
  });

  it("neutralise les caractères de contrôle et de direction", () => {
    const checked = validateAgentQuestion({ question: "a\u001b[31mb‮" });
    expect(checked).toMatchObject({ ok: true });
    expect(JSON.stringify(checked)).not.toMatch(/\\u001b|‮/);
  });
});

describe("supportsAgentQuestions", () => {
  it("à partir de la v32", () => {
    expect(supportsAgentQuestions(31)).toBe(false);
    expect(supportsAgentQuestions(32)).toBe(true);
  });

  it("nom complet de l'outil", () => {
    expect(ASK_USER_TOOL_NAME).toBe("mcp__open_space_questions__ask_user");
  });
});
