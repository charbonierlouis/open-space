import type { BridgeEvent } from "@open-space/shared/contracts";
import { describe, expect, it } from "vitest";
import { formatEventLog } from "./event-log";

describe("formatEventLog — navigateur (#120)", () => {
  it("browser.action : sorte, issue, raison, cible et URL affichable", () => {
    const event: BridgeEvent = {
      type: "browser.action",
      agentId: "a1",
      taskId: "t1",
      actionId: "act-1",
      kind: "click",
      target: "button « Payer »",
      url: "https://shop.test/cart",
      outcome: "awaiting_permission",
      sensitive: "purchase",
      requestId: "req-1",
      timestamp: 1,
    };
    expect(formatEventLog(event)).toBe(
      "[a1] browser.action click awaiting_permission purchase button « Payer » https://shop.test/cart",
    );
  });

  it("browser.action de saisie : la longueur seulement, jamais de valeur", () => {
    const line = formatEventLog({
      type: "browser.action",
      agentId: "a1",
      taskId: "t1",
      actionId: "act-2",
      kind: "type",
      url: "https://example.com/",
      outcome: "done",
      typedLength: 12,
      timestamp: 1,
      // Un champ superflu venu d'ailleurs ne doit pas fuiter dans le journal.
      ...({ text: "S3CR3T" } as object),
    } as BridgeEvent);
    expect(line).toContain("(12 car.)");
    expect(line).not.toContain("S3CR3T");
  });

  it("neutralise la cible venue de la page (aucune séquence ANSI dans le terminal)", () => {
    const line = formatEventLog({
      type: "browser.action",
      agentId: "a1",
      taskId: "t1",
      actionId: "act-3",
      kind: "click",
      target: "ok\u001b[2J‮",
      url: "https://example.com/",
      outcome: "done",
      timestamp: 1,
    });
    // eslint-disable-next-line no-control-regex -- vérification d'absence de contrôles
    expect(line).not.toMatch(/[\u001b‮]/);
  });

  it("browser.state : l'état seulement (le message est destiné à l'app)", () => {
    expect(
      formatEventLog({
        type: "browser.state",
        agentId: "a1",
        taskId: "t1",
        state: "stopped",
        message: "Arrêté par l'utilisateur",
      }),
    ).toBe("[a1] browser.state stopped");
  });

  it("browser.frame : jamais journalisée (image)", () => {
    expect(
      formatEventLog({
        type: "browser.frame",
        agentId: "a1",
        taskId: "t1",
        seq: 1,
        data: "AAAA",
        width: 10,
        height: 10,
        url: "https://example.com/",
        timestamp: 1,
      }),
    ).toBeNull();
  });
});
