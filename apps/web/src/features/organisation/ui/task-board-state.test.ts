import { describe, expect, it } from "vitest";
import { taskFixture } from "../../../testing/organisation-fixtures";
import {
  describeTaskFailure,
  reviewOutcomeMessage,
  initialOverlay,
  overlayReducer,
  reconcileOverlay,
  type Overlay,
} from "./task-board-state";

const anchor = { left: 10, top: 20, bottom: 40 };

describe("overlayReducer : une seule fenêtre ou un seul panneau ouvert sur le tableau", () => {
  it("rien d'ouvert au départ", () => {
    expect(initialOverlay).toEqual({ kind: "none" });
  });

  it("ouvre la création (avec le bureau proposé), la modification, le résultat, la confirmation", () => {
    expect(overlayReducer(initialOverlay, { type: "create", officeId: "a" })).toEqual({
      kind: "create",
      officeId: "a",
    });
    expect(overlayReducer(initialOverlay, { type: "edit", taskId: "t" })).toEqual({
      kind: "edit",
      taskId: "t",
    });
    expect(overlayReducer(initialOverlay, { type: "result", taskId: "t" })).toEqual({
      kind: "result",
      taskId: "t",
    });
    expect(
      overlayReducer(initialOverlay, { type: "confirm", what: "delete", taskId: "t" }),
    ).toEqual({
      kind: "confirm",
      what: "delete",
      taskId: "t",
    });
  });

  it("le choix de l'agent garde d'où il vient (bouton ou dépôt) et son point d'ancrage", () => {
    expect(
      overlayReducer(initialOverlay, { type: "assign", taskId: "t", from: "button", anchor }),
    ).toEqual({ kind: "assign", taskId: "t", from: "button", anchor });
    expect(
      overlayReducer(initialOverlay, { type: "assign", taskId: "t", from: "drop", anchor }),
    ).toMatchObject({ from: "drop" });
  });

  it("ouvrir autre chose remplace ce qui était ouvert ; fermer ramène à rien", () => {
    const menu = overlayReducer(initialOverlay, { type: "menu", taskId: "t", anchor });
    expect(menu).toMatchObject({ kind: "menu" });
    expect(overlayReducer(menu, { type: "edit", taskId: "t" })).toEqual({
      kind: "edit",
      taskId: "t",
    });
    expect(overlayReducer(menu, { type: "close" })).toEqual({ kind: "none" });
  });

  it("le choix de l'agent depuis la création garde le formulaire sous-jacent", () => {
    expect(overlayReducer({ kind: "create", officeId: "a" }, { type: "close" })).toEqual({
      kind: "none",
    });
  });
});

describe("reconcileOverlay : la tâche visée a changé pendant que la fenêtre était ouverte", () => {
  const review = taskFixture({ id: "t", status: "review" });
  const backlog = taskFixture({ id: "t", status: "backlog", agentId: null });
  const todo = taskFixture({ id: "t", status: "todo" });
  const result: Overlay = { kind: "result", taskId: "t" };

  it("garde la fenêtre résultat tant que la tâche est à valider", () => {
    expect(reconcileOverlay(result, [review])).toBe(result);
  });

  it("ferme la fenêtre résultat si la tâche n'est plus à valider ou a disparu", () => {
    expect(reconcileOverlay(result, [todo])).toEqual({ kind: "none" });
    expect(reconcileOverlay(result, [])).toEqual({ kind: "none" });
  });

  it("ferme le choix de l'agent et la modification si la tâche n'est plus modifiable", () => {
    const assign: Overlay = { kind: "assign", taskId: "t", from: "button", anchor };
    expect(reconcileOverlay(assign, [backlog])).toBe(assign);
    expect(reconcileOverlay(assign, [review])).toEqual({ kind: "none" });
    const edit: Overlay = { kind: "edit", taskId: "t" };
    expect(reconcileOverlay(edit, [todo])).toBe(edit);
    expect(reconcileOverlay(edit, [review])).toEqual({ kind: "none" });
  });

  it("ferme le menu et la confirmation d'une tâche disparue, garde la création", () => {
    expect(reconcileOverlay({ kind: "menu", taskId: "t", anchor }, [])).toEqual({ kind: "none" });
    expect(reconcileOverlay({ kind: "confirm", what: "reset", taskId: "t" }, [])).toEqual({
      kind: "none",
    });
    const create: Overlay = { kind: "create", officeId: "a" };
    expect(reconcileOverlay(create, [])).toBe(create);
  });

  it("la confirmation « Remettre à faire » ne survit pas à la fin de la tâche en cours", () => {
    const reset: Overlay = { kind: "confirm", what: "reset", taskId: "t" };
    expect(reconcileOverlay(reset, [taskFixture({ id: "t", status: "in_progress" })])).toBe(reset);
    expect(reconcileOverlay(reset, [review])).toEqual({ kind: "none" });
  });
});

describe("describeTaskFailure : le message affiché à l'utilisateur", () => {
  it("affiche tel quel le message de l'API (transition interdite, réservation active…)", () => {
    expect(
      describeTaskFailure({
        kind: "rejected",
        code: "task_claimed",
        message: "La tâche vient d'être envoyée à l'ordinateur : son agent ne peut pas changer.",
      }),
    ).toBe("La tâche vient d'être envoyée à l'ordinateur : son agent ne peut pas changer.");
  });

  it("une saisie refusée donne son message", () => {
    expect(
      describeTaskFailure({ kind: "invalid", field: "title", message: "Titre trop court." }),
    ).toBe("Titre trop court.");
  });

  it("panne et chargement en cours : mots simples", () => {
    expect(describeTaskFailure({ kind: "unavailable" })).toBe(
      "Le serveur ne répond pas. Réessayez dans un instant.",
    );
    expect(describeTaskFailure({ kind: "not_ready" })).toBe(
      "Les tâches se chargent encore, réessayez dans un instant.",
    );
  });
});

describe("reviewOutcomeMessage : ce que l'on annonce après la relecture", () => {
  const done = (status: "done" | "todo" | "backlog") =>
    taskFixture({ title: "Tarifs", status, agentId: status === "backlog" ? null : "a1" });

  it("valider", () => {
    expect(reviewOutcomeMessage("approve", done("done"), "Rose")).toBe("« Tarifs » est validée.");
  });

  it("redemander : la tâche repart chez son agent", () => {
    expect(reviewOutcomeMessage("rework", done("todo"), "Rose")).toBe(
      "« Tarifs » est redemandée à Rose.",
    );
  });

  it("redemander alors que l'agent est parti : la tâche est retournée dans la boîte à idées", () => {
    expect(reviewOutcomeMessage("rework", done("backlog"), "l'agent")).toBe(
      "« Tarifs » est retournée dans la boîte à idées (son agent a changé de bureau).",
    );
  });
});

describe("fenêtre « Le CEO » (#88)", () => {
  it("se garde tant que la tâche existe, se ferme si elle disparaît", () => {
    const overlay = overlayReducer(initialOverlay, { type: "ceo", taskId: "t1" });
    expect(overlay).toEqual({ kind: "ceo", taskId: "t1" });
    expect(reconcileOverlay(overlay, [taskFixture({ id: "t1", status: "todo" })])).toBe(overlay);
    expect(reconcileOverlay(overlay, [])).toEqual(initialOverlay);
  });
});

describe("fenêtres de workflow du tableau (#75)", () => {
  it("ouvre le choix du workflow (carte du Backlog ou À faire) et le suivi (carte En cours)", () => {
    expect(overlayReducer(initialOverlay, { type: "workflow-launch", taskId: "t" })).toEqual({
      kind: "workflow-launch",
      taskId: "t",
    });
    expect(overlayReducer(initialOverlay, { type: "workflow-run", taskId: "t" })).toEqual({
      kind: "workflow-run",
      taskId: "t",
    });
  });

  it("le choix du workflow se ferme quand la tâche n'est plus au Backlog ni à faire (lancée, supprimée)", () => {
    const open: Overlay = { kind: "workflow-launch", taskId: "t" };
    for (const status of ["backlog", "todo"] as const) {
      expect(reconcileOverlay(open, [taskFixture({ id: "t", status })])).toBe(open);
    }
    expect(reconcileOverlay(open, [taskFixture({ id: "t", status: "in_progress" })])).toEqual(
      initialOverlay,
    );
    expect(reconcileOverlay(open, [])).toEqual(initialOverlay);
  });

  it("le suivi reste ouvert tant que la tâche est en cours ou à valider, se ferme sinon", () => {
    const open: Overlay = { kind: "workflow-run", taskId: "t" };
    for (const status of ["in_progress", "review"] as const) {
      expect(reconcileOverlay(open, [taskFixture({ id: "t", status })])).toBe(open);
    }
    expect(reconcileOverlay(open, [taskFixture({ id: "t", status: "done" })])).toEqual(
      initialOverlay,
    );
    expect(reconcileOverlay(open, [])).toEqual(initialOverlay);
  });
});
