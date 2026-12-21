import { describe, expect, it, vi } from "vitest";
import { trustConnectorAndAnswer } from "./connector-trust-flow";

const offer = {
  connector: "slack",
  buttonLabel: "Toujours autoriser ce connecteur",
  announcement: "Connecteur slack autorisé automatiquement",
  hint: "x",
};

describe("trustConnectorAndAnswer : accord local, puis réponse « autoriser » (#298)", () => {
  it("succès : l'accord est obtenu, PUIS la demande est autorisée, et le résultat annoncé", async () => {
    const order: string[] = [];
    const trust = vi.fn(async () => {
      order.push("accord");
      return { ok: true } as const;
    });
    const answer = vi.fn(() => {
      order.push("réponse");
      return true;
    });
    const outcome = await trustConnectorAndAnswer({
      offer,
      trust,
      answer,
      stillPending: () => true,
    });
    expect(trust).toHaveBeenCalledWith("slack");
    expect(order).toEqual(["accord", "réponse"]);
    expect(outcome).toEqual({ status: "done", announcement: offer.announcement });
  });

  it("accord refusé : rien n'est répondu, la demande reste ouverte et le message est celui du refus", async () => {
    const answer = vi.fn(() => true);
    const outcome = await trustConnectorAndAnswer({
      offer,
      trust: async () => ({
        ok: false,
        message: "Autorisation de slack refusée sur votre ordinateur",
      }),
      answer,
      stillPending: () => true,
    });
    expect(answer).not.toHaveBeenCalled();
    expect(outcome).toEqual({
      status: "failed",
      announcement: "Autorisation de slack refusée sur votre ordinateur. La demande reste ouverte.",
    });
  });

  it("la demande n'attend plus après l'accord : le connecteur est autorisé, aucune réponse", async () => {
    const answer = vi.fn(() => true);
    const outcome = await trustConnectorAndAnswer({
      offer,
      trust: async () => ({ ok: true }),
      answer,
      stillPending: () => false,
    });
    expect(answer).not.toHaveBeenCalled();
    expect(outcome).toEqual({
      status: "gone",
      announcement: `${offer.announcement}, mais la demande n'attendait plus.`,
    });
  });

  it("réponse non partie : le connecteur est autorisé, la demande reste à autoriser", async () => {
    const outcome = await trustConnectorAndAnswer({
      offer,
      trust: async () => ({ ok: true }),
      answer: () => false,
      stillPending: () => true,
    });
    expect(outcome.status).toBe("not_sent");
    expect(outcome.announcement).toContain("réessayez d'autoriser la demande");
  });
});
