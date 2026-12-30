import { describe, expect, it, vi } from "vitest";
import { err, ok } from "@/features/organisation/domain/result";
import { taskFixture } from "@/testing/organisation-fixtures";
import {
  abandoningPause,
  answeringThenDispatch,
  requestingDispatch,
  type BoardActions,
  limitThenDispatch,
} from "./task-actions";

const view = (({ attempt: _attempt, ...rest }) => (void _attempt, rest))(taskFixture());

const base = (): BoardActions => ({
  createTask: vi.fn(async () => ok(view)),
  updateTask: vi.fn(async () => ok(view)),
  assignTask: vi.fn(async () => ok(view)),
  assignTaskToGroup: vi.fn(async () => ok(view)),
  unassignTask: vi.fn(async () => ok(view)),
  changeTaskStatus: vi.fn(async () => ok(view)),
  deleteTask: vi.fn(async () => ok(undefined)),
});

describe("answeringThenDispatch (#260)", () => {
  const request = { attemptId: "x", answer: "Oui" };

  it("une réponse acceptée relance aussitôt la répartition, un refus non", async () => {
    const dispatch = vi.fn();
    await answeringThenDispatch(async () => err({ kind: "unavailable" as const }), dispatch)(
      "t",
      request,
    );
    expect(dispatch).not.toHaveBeenCalled();
    expect(await answeringThenDispatch(async () => ok(view), dispatch)("t", request)).toEqual(
      ok(view),
    );
    expect(dispatch).toHaveBeenCalledTimes(1);
  });
});

describe("requestingDispatch : la répartition est demandée après un travail confié", () => {
  it("après une affectation réussie : demande de répartition (sans attendre le passage de 30 s)", async () => {
    const dispatch = vi.fn();
    const actions = requestingDispatch(base(), dispatch);
    await actions.assignTask("t", "rose");
    expect(dispatch).toHaveBeenCalledTimes(1);
  });

  it("après une affectation refusée : aucune demande", async () => {
    const dispatch = vi.fn();
    const raw = base();
    raw.assignTask = vi.fn(async () => err({ kind: "unavailable" as const }));
    await requestingDispatch(raw, dispatch).assignTask("t", "rose");
    expect(dispatch).not.toHaveBeenCalled();
  });

  it("création directement À faire : demande ; dans le Backlog : aucune", async () => {
    const dispatch = vi.fn();
    const actions = requestingDispatch(base(), dispatch);
    await actions.createTask({ officeId: "o", title: "T", description: "" });
    expect(dispatch).not.toHaveBeenCalled();
    await actions.createTask({ officeId: "o", title: "T", description: "", agentId: "rose" });
    expect(dispatch).toHaveBeenCalledTimes(1);
  });

  it("redemander, relancer, remettre à faire : demande ; valider : aucune", async () => {
    const dispatch = vi.fn();
    const actions = requestingDispatch(base(), dispatch);
    await actions.changeTaskStatus("t", { action: "approve" });
    expect(dispatch).not.toHaveBeenCalled();
    await actions.changeTaskStatus("t", { action: "rework", feedback: "x" });
    await actions.changeTaskStatus("t", { action: "retry" });
    await actions.changeTaskStatus("t", { action: "reset" });
    expect(dispatch).toHaveBeenCalledTimes(3);
  });

  it("retirer, modifier, supprimer : jamais de demande, et les résultats passent tels quels", async () => {
    const dispatch = vi.fn();
    const actions = requestingDispatch(base(), dispatch);
    expect(await actions.unassignTask("t")).toEqual(ok(view));
    await actions.updateTask("t", { title: "x" });
    expect(await actions.deleteTask("t")).toEqual(ok(undefined));
    expect(dispatch).not.toHaveBeenCalled();
  });
});

describe("limitThenDispatch : nombre d'agents au travail (#411)", () => {
  it("demande une répartition après un enregistrement réussi, jamais après un échec", async () => {
    const requestDispatch = vi.fn();
    const failed = { ok: false, error: { kind: "unavailable" } } as const;
    expect(await limitThenDispatch(async () => failed, requestDispatch)(8)).toEqual(failed);
    expect(requestDispatch).not.toHaveBeenCalled();
    const saved = { ok: true, value: "entreprise" } as const;
    expect(await limitThenDispatch(async () => saved, requestDispatch)(8)).toEqual(saved);
    expect(requestDispatch).toHaveBeenCalledTimes(1);
  });
});

describe("requestingDispatch : tâche confiée à un groupe (#416)", () => {
  it("à la création comme ensuite, le premier membre libre est cherché aussitôt", async () => {
    const dispatch = vi.fn();
    const actions = requestingDispatch(base(), dispatch);
    await actions.assignTaskToGroup("t", "g");
    await actions.createTask({ officeId: "a", title: "x", description: "", groupId: "g" });
    expect(dispatch).toHaveBeenCalledTimes(2);
    await actions.createTask({ officeId: "a", title: "x", description: "" });
    expect(dispatch).toHaveBeenCalledTimes(2);
  });
});

describe("abandoningPause : « Remettre à faire » une tâche en pause (#423)", () => {
  const reset = { action: "reset" } as const;
  const setup = (agentId: string | null, linked = true) => {
    const actions = base();
    const interrupt = vi.fn(() => true);
    const wrapped = abandoningPause(actions, () => agentId, { linked, interrupt });
    return { actions, interrupt, wrapped };
  };

  it("abandonne la session en pause sur l'ordinateur, avant la répartition", async () => {
    const { actions, interrupt, wrapped } = setup("rose");
    const order: string[] = [];
    interrupt.mockImplementation(() => order.push("interrupt") > 0);
    await requestingDispatch(wrapped, () => order.push("dispatch")).changeTaskStatus("t", reset);
    expect(actions.changeTaskStatus).toHaveBeenCalledWith("t", reset);
    expect(interrupt).toHaveBeenCalledWith("rose");
    expect(order).toEqual(["interrupt", "dispatch"]);
  });

  it("ordinateur non relié : rien n'est changé et la raison est dite", async () => {
    const { actions, interrupt, wrapped } = setup("rose", false);
    const result = await wrapped.changeTaskStatus("t", reset);
    expect(result).toMatchObject({ ok: false, error: { kind: "rejected" } });
    expect(actions.changeTaskStatus).not.toHaveBeenCalled();
    expect(interrupt).not.toHaveBeenCalled();
  });

  it("refus du serveur : la session en pause est gardée", async () => {
    const { actions, interrupt, wrapped } = setup("rose");
    vi.mocked(actions.changeTaskStatus).mockResolvedValue(err({ kind: "unavailable" }));
    await wrapped.changeTaskStatus("t", reset);
    expect(interrupt).not.toHaveBeenCalled();
  });

  it("tâche sans pause : rien n'est envoyé à l'ordinateur, même non relié", async () => {
    const { actions, interrupt, wrapped } = setup(null, false);
    await wrapped.changeTaskStatus("t", reset);
    expect(actions.changeTaskStatus).toHaveBeenCalled();
    expect(interrupt).not.toHaveBeenCalled();
  });
});
