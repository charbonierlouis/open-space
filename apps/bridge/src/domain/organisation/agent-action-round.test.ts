import type { AgentActionOutcome } from "@open-space/shared/domain";
import { describe, expect, it } from "vitest";
import { AgentActionRound } from "./agent-action-round";

const done: AgentActionOutcome = {
  status: "done",
  result: { kind: "create_task", taskId: "t9", taskStatus: "todo", officeId: "o1" },
};
const refused = (code: "invalid_action" | "unavailable"): AgentActionOutcome => ({
  status: "refused",
  code,
  message: `refus ${code}`,
});

describe("AgentActionRound", () => {
  it("la première réponse définitive (créée) conclut la demande", () => {
    const round = new AgentActionRound("create_task", ["c1", "c2"]);
    expect(round.answer("c2", done)).toEqual({ kind: "settled", outcome: done });
  });

  it("un refus autre qu'unavailable est définitif", () => {
    const round = new AgentActionRound("create_task", ["c1", "c2"]);
    const outcome = refused("invalid_action");
    expect(round.answer("c1", outcome)).toEqual({ kind: "settled", outcome });
  });

  it("unavailable n'est pas définitif : on attend les autres connexions ouvertes", () => {
    const round = new AgentActionRound("create_task", ["c1", "c2"]);
    expect(round.answer("c1", refused("unavailable"))).toEqual({ kind: "waiting" });
    expect(round.answer("c2", done)).toEqual({ kind: "settled", outcome: done });
  });

  it("unavailable de toutes les connexions ouvertes conclut", () => {
    const round = new AgentActionRound("create_task", ["c1", "c2"]);
    round.answer("c1", refused("unavailable"));
    const last = refused("unavailable");
    expect(round.answer("c2", last)).toEqual({ kind: "settled", outcome: last });
  });

  it("une connexion qui se ferme n'est plus attendue ; sans autre attendue après un unavailable, on attend l'échéance", () => {
    const round = new AgentActionRound("create_task", ["c1", "c2"]);
    round.answer("c1", refused("unavailable"));
    expect(round.removeRecipient("c2")).toMatchObject({ kind: "settled" });

    const alone = new AgentActionRound("create_task", ["c1"]);
    expect(alone.removeRecipient("c1")).toEqual({ kind: "waiting" });
  });

  it("une connexion rejouée compte parmi les attendues", () => {
    const round = new AgentActionRound("create_task", ["c1"]);
    round.addRecipient("c2");
    expect(round.answer("c1", refused("unavailable"))).toEqual({ kind: "waiting" });
  });

  it("un résultat d'une autre sorte que la demande est invalide et ne conclut rien", () => {
    const round = new AgentActionRound("create_task", ["c1"]);
    const other = {
      status: "done",
      result: { kind: "start_workflow", taskId: "t", taskStatus: "todo", officeId: "o" },
    } as unknown as AgentActionOutcome;
    expect(round.answer("c1", other)).toEqual({ kind: "invalid" });
    expect(round.answer("c1", done)).toMatchObject({ kind: "settled" });
  });
});
