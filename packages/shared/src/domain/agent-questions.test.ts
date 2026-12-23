import { describe, expect, it } from "vitest";
import {
  AGENT_QUESTIONS_PROTOCOL_VERSION,
  ASK_USER_TOOL,
  INTERNAL_MCP_SERVER_PREFIX,
  MAX_AGENT_QUESTION_LENGTH,
  MIN_PROTOCOL_VERSION,
  PROTOCOL_VERSION,
  QUESTION_MCP_SERVER_NAME,
} from ".";

describe("question d'un agent (#326) : vocabulaire partagé", () => {
  it("est un ajout négocié : la plage de compatibilité ne se resserre pas", () => {
    expect(AGENT_QUESTIONS_PROTOCOL_VERSION).toBe(32);
    expect(PROTOCOL_VERSION).toBeGreaterThanOrEqual(AGENT_QUESTIONS_PROTOCOL_VERSION);
    expect(MIN_PROTOCOL_VERSION).toBeLessThan(AGENT_QUESTIONS_PROTOCOL_VERSION);
  });

  it("l'outil vit dans un serveur interne : aucun connecteur ne peut prendre ce nom", () => {
    expect(QUESTION_MCP_SERVER_NAME.startsWith(`${INTERNAL_MCP_SERVER_PREFIX}_`)).toBe(true);
    expect(ASK_USER_TOOL).toBe("ask_user");
  });

  it("borne la question", () => {
    expect(MAX_AGENT_QUESTION_LENGTH).toBe(1000);
  });
});
