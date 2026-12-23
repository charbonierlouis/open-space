import { describe, expect, it } from "vitest";
import { tasksOnDisconnectedComputer } from "./disconnected-computer";

const task = (id: string, status: "todo" | "in_progress" | "done") => ({
  id,
  status,
  pendingQuestion: null,
});

it("une tâche qui attend une réponse n'a pas de session à perdre (#327)", () => {
  const pendingQuestion = { text: "Quoi ?", askedAt: 1, attemptId: "x" };
  expect(
    tasksOnDisconnectedComputer("disconnected", [
      { id: "t1", status: "in_progress", pendingQuestion },
    ]),
  ).toEqual([]);
});

describe("tasksOnDisconnectedComputer", () => {
  const tasks = [task("t1", "in_progress"), task("t2", "todo"), task("t3", "done")];

  it("est vide quand l'ordinateur est relié", () => {
    expect(tasksOnDisconnectedComputer("connected", tasks)).toEqual([]);
  });

  it.each(["idle", "connecting", "disconnected", "rejected"] as const)(
    "désigne les tâches en cours quand la connexion est « %s »",
    (status) => {
      expect(tasksOnDisconnectedComputer(status, tasks)).toEqual(["t1"]);
    },
  );

  it("est vide sans tâche en cours", () => {
    expect(tasksOnDisconnectedComputer("disconnected", [task("t2", "todo")])).toEqual([]);
  });

  it("garde l'ordre des tâches", () => {
    expect(
      tasksOnDisconnectedComputer("disconnected", [
        task("b", "in_progress"),
        task("a", "in_progress"),
      ]),
    ).toEqual(["b", "a"]);
  });
});
