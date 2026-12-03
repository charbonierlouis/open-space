import { describe, expect, it } from "vitest";
import {
  MAX_ACTIVITY_MESSAGE_LENGTH,
  agentActivity,
  officeActivity,
  taskActivity,
  toActivityEntry,
  truncateActivityMessage,
} from "./activity";

describe("truncateActivityMessage", () => {
  it("laisse un message court intact", () => {
    expect(truncateActivityMessage("court")).toBe("court");
    expect(truncateActivityMessage("x".repeat(500))).toHaveLength(500);
  });
  it("coupe à 500 caractères avec une ellipse", () => {
    const out = truncateActivityMessage("x".repeat(501));
    expect(MAX_ACTIVITY_MESSAGE_LENGTH).toBe(500);
    expect(out).toHaveLength(500);
    expect(out.endsWith("…")).toBe(true);
  });
  it("ne coupe pas une paire de substitution UTF-16 (emoji à la limite)", () => {
    // 498 caractères + un emoji (2 unités) : la coupe à 499 unités tombe entre les deux moitiés.
    const out = truncateActivityMessage(`${"x".repeat(498)}😀${"y".repeat(10)}`);
    expect(out).toBe(`${"x".repeat(498)}…`);
    expect(out.length).toBeLessThanOrEqual(MAX_ACTIVITY_MESSAGE_LENGTH);
    expect(out).not.toMatch(/[\ud800-\udbff](?![\udc00-\udfff])/);
  });
  it("garde un emoji entier quand il tient avant l'ellipse", () => {
    const out = truncateActivityMessage(`${"x".repeat(497)}😀${"y".repeat(10)}`);
    expect(out).toBe(`${"x".repeat(497)}😀…`);
    expect(out).toHaveLength(500);
  });
});

describe("entrées de journal", () => {
  const office = { id: "o1", name: "Siège" };
  const agent = { id: "a1", name: "Ada", officeId: "o1" };
  const task = { id: "t1", title: "Écrire", officeId: "o1", agentId: "a1" };

  it("décrit un bureau", () => {
    expect(officeActivity("office.opened", office, 5)).toEqual({
      at: 5,
      kind: "office.opened",
      officeId: "o1",
      agentId: null,
      taskId: null,
      message: "Bureau ouvert : Siège",
    });
  });

  it("décrit un agent, avec ou sans bureau", () => {
    expect(agentActivity("agent.hired", agent, 5)).toMatchObject({
      officeId: "o1",
      agentId: "a1",
      taskId: null,
      message: "Agent recruté : Ada",
    });
    expect(agentActivity("agent.dismissed", { ...agent, officeId: null }, 5).officeId).toBeNull();
  });

  it("décrit une tâche et son détail optionnel", () => {
    expect(taskActivity("task.started", task, 5)).toMatchObject({
      officeId: "o1",
      agentId: "a1",
      taskId: "t1",
      message: "Tâche démarrée : Écrire",
    });
    expect(taskActivity("task.failed", task, 5, "max_turns").message).toBe(
      "Tâche en échec : Écrire (max_turns)",
    );
  });

  it("décrit une session perdue et une relance", () => {
    expect(taskActivity("task.lost", task, 5).message).toBe("Session perdue : Écrire");
    expect(taskActivity("task.retried", task, 5).message).toBe("Tâche relancée : Écrire");
    expect(taskActivity("task.delegated", task, 5, "Camille").message).toBe(
      "Tâche confiée par le CEO : Écrire (Camille)",
    );
  });

  it("tronque les messages trop longs", () => {
    const long = { ...task, title: "x".repeat(600) };
    expect(taskActivity("task.created", long, 5).message).toHaveLength(500);
  });

  it("ajoute l'identifiant pour obtenir l'entrée", () => {
    const draft = officeActivity("office.closed", office, 5);
    expect(toActivityEntry("e1", draft)).toEqual({ id: "e1", ...draft });
  });
});
