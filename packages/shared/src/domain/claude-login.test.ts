import { describe, expect, it } from "vitest";
import {
  CEO_CHAT_FAILURE_REASONS,
  CEO_FAILURE_REASONS,
  CLAUDE_LOGIN_FAILURE_REASONS,
  CLAUDE_LOGIN_PROTOCOL_VERSION,
  CLAUDE_USAGE_PROTOCOL_VERSION,
  MIN_PROTOCOL_VERSION,
  PROTOCOL_VERSION,
  TASK_FAILURE_REASONS,
} from "./index";

describe("version du protocole (#216)", () => {
  it("v25 : ajout pur, négocié ; la plage reste ouverte aux pairs v12", () => {
    expect(PROTOCOL_VERSION).toBeGreaterThanOrEqual(25);
    expect(CLAUDE_LOGIN_PROTOCOL_VERSION).toBe(25);
    expect(CLAUDE_LOGIN_PROTOCOL_VERSION).toBeGreaterThan(CLAUDE_USAGE_PROTOCOL_VERSION);
    expect(MIN_PROTOCOL_VERSION).toBe(12);
  });
});

describe("raisons d'échec (#216)", () => {
  it("liste toutes les raisons d'échec d'une tâche, `not_signed_in` comprise", () => {
    expect([...TASK_FAILURE_REASONS].sort()).toEqual(
      ["execution_error", "interrupted", "max_turns", "not_signed_in", "usage_limit"].sort(),
    );
  });

  it("ajoute `not_signed_in` aux décisions et à la discussion du CEO", () => {
    expect(CEO_FAILURE_REASONS).toContain("not_signed_in");
    expect(CEO_CHAT_FAILURE_REASONS).toContain("not_signed_in");
  });

  it("énumère les échecs du lancement de la connexion à Claude", () => {
    expect([...CLAUDE_LOGIN_FAILURE_REASONS].sort()).toEqual(["binary_not_found", "no_terminal"]);
  });
});
