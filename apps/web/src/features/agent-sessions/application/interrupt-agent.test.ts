import { describe, expect, it } from "vitest";
import { FakeSessionLink } from "../../../testing/fake-session-link";
import { InterruptAgent } from "./interrupt-agent";

describe("InterruptAgent", () => {
  it("envoie agent.interrupt pour l'agent", () => {
    const link = new FakeSessionLink();
    expect(new InterruptAgent(link).execute("a1")).toBe(true);
    expect(link.sent).toEqual([{ type: "InterruptAgent", agentId: "a1" }]);
  });

  it("renvoie false quand l'ordinateur n'est pas relié", () => {
    const link = new FakeSessionLink();
    link.linked = false;
    expect(new InterruptAgent(link).execute("a1")).toBe(false);
    expect(link.sent).toEqual([]);
  });
});
