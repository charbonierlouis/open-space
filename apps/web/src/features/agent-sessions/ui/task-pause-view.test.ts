import { describe, expect, it } from "vitest";
import { agentLiveView, journalLine, type PanelTask } from "./agent-live-view";
import { taskMessageView } from "./task-message-view";
import { taskPauseView } from "./task-pause-view";

const view = (over: Partial<Parameters<typeof taskPauseView>[0]> = {}) =>
  taskPauseView({ name: "Camille", phase: "working", supported: true, linked: true, ...over });

describe("bouton « Mettre en pause » / « Reprendre » (#423)", () => {
  it("au travail, puis pendant la demande", () => {
    expect(view()).toMatchObject({ action: "pause", label: "Mettre en pause", enabled: true });
    expect(view({ phase: "pausing" })).toMatchObject({
      label: "Mise en pause…",
      enabled: false,
      notice: "Mise en pause… L'action en cours de Camille est arrêtée.",
    });
  });

  it("en pause : dit ce qui va se passer, action coupée comprise", () => {
    const paused = view({ phase: "paused" });
    expect(paused).toMatchObject({ action: "resume", label: "Reprendre", enabled: true });
    expect(paused.notice).toBe(
      "Camille est en pause et reprendra là où le travail s'est arrêté. L'action arrêtée par la pause peut être refaite.",
    );
    expect(view({ phase: "resuming" })).toMatchObject({ label: "Reprise…", enabled: false });
  });

  it("assistant trop ancien : pas de bouton ; ordinateur non relié : inactif", () => {
    expect(view({ supported: false }).visible).toBe(false);
    expect(view({ linked: false })).toMatchObject({ visible: true, enabled: false });
  });

  it.each([
    ["resume", "capacity_reached", /places sont prises/],
    ["resume", "project_changed", /Abandonnez/],
    ["resume", "task_finished", /Remettre à faire.*étape de workflow, arrêtez le workflow/],
    ["resume", "not_paused", /travaille déjà/],
    ["resume", "agent_mismatch", /ne correspond plus/],
    ["resume", "attempt_mismatch", /relancée entre-temps/],
    ["pause", "task_finished", /a terminé sa tâche/],
  ] as const)("explique un refus : %s %s", (command, reason, text) => {
    expect(view({ phase: "paused", rejection: { command, reason } }).error).toMatch(text);
  });

  it("montre le motif du serveur", () => {
    expect(view({ phase: "paused", message: "Complet." }).error).toBe("Complet.");
  });
});

describe("onglet « En direct » d'une tâche en pause (#423)", () => {
  const task: PanelTask = {
    id: "t1",
    title: "Page d'accueil",
    description: "",
    status: "in_progress",
    agentId: "a1",
    updatedAt: 0,
  };
  const live = (over: Partial<Parameters<typeof agentLiveView>[0]> = {}) =>
    agentLiveView({
      agentId: "a1",
      name: "Camille",
      officeName: "Studio",
      tasks: [task],
      activity: { agentId: "a1", taskId: "t1", activity: "idle", since: 0 },
      now: 0,
      linked: true,
      ...over,
    });

  it("statut distinct de la limite d'utilisation", () => {
    const view = live({ pauses: { t1: { phase: "paused" } }, paused: true });
    expect(view.status).toEqual({ label: "En pause", live: false, paused: true });
    expect(view.current).toMatchObject({ taskId: "t1", phase: "paused" });
    expect(live({ pauses: { t1: { phase: "pausing" } } }).status.label).toBe("Mise en pause…");
  });

  it("l'état du serveur suffit quand l'ordinateur ne dit rien, qui reste signalé s'il est coupé", () => {
    const tasks = [{ ...task, paused: true }];
    expect(live({ tasks, activity: undefined }).status.label).toBe("En pause");
    const offline = live({ tasks, activity: undefined, linked: false });
    expect(offline.status.label).toBe("Ordinateur déconnecté");
    expect(offline.current?.phase).toBe("paused");
  });

  it("reprise depuis un autre onglet : l'activité de l'agent l'emporte sur l'état du serveur", () => {
    const view = live({
      tasks: [{ ...task, paused: true }],
      activity: { agentId: "a1", taskId: "t1", activity: "editing", since: 0 },
    });
    expect(view.status.live).toBe(true);
    expect(view.current?.phase).toBe("working");
  });

  it("journal et aide du champ", () => {
    expect(journalLine({ id: 1, at: 0, kind: "paused" }).title).toBe("Pause demandée par vous");
    expect(journalLine({ id: 1, at: 0, kind: "resumed" }).title).toBe("Reprend la tâche");
    const message = taskMessageView({
      name: "Camille",
      availability: "available",
      running: true,
      attemptKnown: true,
      draftFor: null,
      paused: true,
      draft: "Utilise le bleu",
      attempt: null,
      entry: undefined,
    });
    expect(message.help).toMatch(/^Votre message sera lu à la reprise\./);
    expect(message.canSend).toBe(true);
  });
});
