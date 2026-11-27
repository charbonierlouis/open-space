import type { BridgeEvent } from "@open-space/shared/contracts";
import { describe, expect, it } from "vitest";
import { FakeLogger } from "../../testing/fake-logger";
import { BridgeEventPublisher } from "./bridge-event-publisher";

describe("BridgeEventPublisher", () => {
  it("traduit l'événement de domaine et le remet à l'émetteur", () => {
    const sent: BridgeEvent[] = [];
    new BridgeEventPublisher((e) => sent.push(e), new FakeLogger()).publish({
      kind: "TaskStarted",
      taskId: "t1",
      agentId: "a1",
      attemptId: "at1",
    });
    expect(sent).toEqual([{ type: "task.started", taskId: "t1", agentId: "a1", attemptId: "at1" }]);
  });

  it("une erreur de l'émetteur est journalisée, jamais propagée", () => {
    const logger = new FakeLogger();
    const publisher = new BridgeEventPublisher(() => {
      throw new Error("socket fermé");
    }, logger);
    expect(() =>
      publisher.publish({ kind: "TaskStarted", taskId: "t1", agentId: "a1", attemptId: "at1" }),
    ).not.toThrow();
    expect(logger.errors).toEqual(["Erreur lors de l'émission d'un événement : socket fermé"]);
  });

  it("journalise aussi une valeur levée qui n'est pas une Error", () => {
    const logger = new FakeLogger();
    new BridgeEventPublisher(() => {
      throw "boum";
    }, logger).publish({ kind: "InterruptRejected", agentId: "a1" });
    expect(logger.errors).toEqual(["Erreur lors de l'émission d'un événement : boum"]);
  });
});
