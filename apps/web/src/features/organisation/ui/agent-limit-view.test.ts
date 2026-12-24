import { describe, expect, it, vi } from "vitest";
import { err, ok, type Result } from "../domain/result";
import type { CompanyApiFailure } from "../application/company-api";
import {
  AGENT_LIMIT_OPTIONS,
  AGENT_LIMIT_TEXT,
  agentLimitSavedMessage,
  computerLimitMessage,
  createLatestSaver,
  describeAgentLimitFailure,
} from "./agent-limit-view";

describe("réglage « Agents au travail en même temps » (#411)", () => {
  it("propose 1 à 10 et explique l'effet sur le quota, l'ordinateur et les bornes", () => {
    expect(AGENT_LIMIT_OPTIONS).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(AGENT_LIMIT_TEXT.label).toBe("Agents au travail en même temps");
    expect(AGENT_LIMIT_TEXT.help).toContain("quota Claude");
    expect(AGENT_LIMIT_TEXT.help).toContain("ordinateur");
    expect(AGENT_LIMIT_TEXT.help).toContain("De 1 à 10");
  });

  it("confirme au singulier comme au pluriel", () => {
    expect(agentLimitSavedMessage(1)).toBe("Enregistré : 1 agent au travail à la fois.");
    expect(agentLimitSavedMessage(4)).toBe("Enregistré : 4 agents au travail en même temps.");
  });

  it("dit pourquoi l'enregistrement a échoué et que l'ancienne valeur est gardée", () => {
    const kept = "Le réglage reste à 3.";
    expect(describeAgentLimitFailure({ kind: "unavailable" }, 3)).toContain(kept);
    expect(
      describeAgentLimitFailure({ kind: "rejected", code: "invalid", message: "Refusé." }, 3),
    ).toBe(`Refusé. ${kept}`);
    expect(describeAgentLimitFailure({ kind: "unauthenticated" }, 3)).toContain("reconnectez-vous");
  });
});

describe("computerLimitMessage : l'ordinateur relié accepte moins que le réglage (#412)", () => {
  it("le dit seulement quand sa capacité est inférieure", () => {
    expect(computerLimitMessage(8, 3)).toBe(
      "Cet ordinateur limite à 3 agents en même temps, même si vous choisissez plus.",
    );
    expect(computerLimitMessage(2, 1)).toContain("limite à 1 agent en même temps");
    expect(computerLimitMessage(3, 3)).toBeNull();
    expect(computerLimitMessage(3, 10)).toBeNull();
  });

  it("aucun ordinateur relié : rien à dire", () => {
    expect(computerLimitMessage(8, null)).toBeNull();
  });
});

describe("createLatestSaver : changements rapides (flèches du clavier)", () => {
  it("un seul envoi à la fois ; seule la dernière valeur choisie part ensuite et compte", async () => {
    const sent: number[] = [];
    const pending: Array<(result: Result<unknown, CompanyApiFailure>) => void> = [];
    const send = vi.fn(
      (value: number) =>
        new Promise<Result<unknown, CompanyApiFailure>>((resolve) => {
          sent.push(value);
          pending.push(resolve);
        }),
    );
    const settled = vi.fn();
    const save = createLatestSaver();
    void save(4, send, settled);
    void save(5, send, settled);
    void save(6, send, settled);
    expect(sent).toEqual([4]);
    pending[0]!(ok(null));
    await vi.waitFor(() => expect(sent).toEqual([4, 6]));
    expect(settled).not.toHaveBeenCalled();
    pending[1]!(err({ kind: "unavailable" }));
    await vi.waitFor(() => expect(settled).toHaveBeenCalledTimes(1));
    expect(settled).toHaveBeenCalledWith(6, err({ kind: "unavailable" }));
  });

  it("repart après un envoi terminé", async () => {
    const send = vi.fn(async () => ok(null));
    const settled = vi.fn();
    const save = createLatestSaver();
    await save(4, send, settled);
    await save(2, send, settled);
    expect(settled.mock.calls.map(([value]) => value)).toEqual([4, 2]);
  });
});
