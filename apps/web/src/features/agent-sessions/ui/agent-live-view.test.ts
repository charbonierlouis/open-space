import { describe, expect, it } from "vitest";
import type { JournalEntry } from "../domain/activity-journal";
import {
  INTERRUPT_CONFIRM_LABEL,
  agentLiveView,
  confirmInterrupt,
  interruptFocusTarget,
  interruptQuestion,
  interruptWarning,
  journalLine,
  nextTabIndex,
  type PanelTask,
} from "./agent-live-view";

const MIN = 60_000;
const task = (over: Partial<PanelTask> = {}): PanelTask => ({
  id: "t1",
  title: "Page d'accueil",
  description: "Refais le haut",
  status: "in_progress",
  agentId: "a1",
  updatedAt: 0,
  ...over,
});
const view = (over: Partial<Parameters<typeof agentLiveView>[0]> = {}) =>
  agentLiveView({
    name: "Camille",
    officeName: "Studio Web",
    tasks: [task()],
    activity: { agentId: "a1", taskId: "t1", activity: "running_command", since: 0 },
    agentId: "a1",
    now: 5 * MIN,
    linked: true,
    ...over,
  });

describe("agentLiveView", () => {
  it("tâche en attente d'une réponse (#328) : statut en texte, rien à interrompre", () => {
    const waiting = task({ awaitingAnswer: true });
    const v = view({ tasks: [waiting], activity: undefined });
    expect(v.status).toEqual({ label: "Attend votre réponse", live: false });
    expect(v.current).toBeNull();
    expect(v.free?.message).toBe("Camille reprendra sa tâche avec votre réponse.");
    expect(v.free?.recent[0]?.statusLabel).toBe("attend votre réponse");
    // Une autre tâche tourne : c'est elle que montre « En direct ».
    const other = view({
      tasks: [waiting, task({ id: "t2", title: "Autre" })],
      activity: { agentId: "a1", taskId: "t2", activity: "thinking", since: 0 },
    });
    expect(other.current?.title).toBe("Autre");
  });

  it("statut en direct et carte de la tâche en cours", () => {
    const v = view();
    expect(v.status).toEqual({ label: "Lance une commande…", live: true });
    expect(v.current).toMatchObject({
      title: "Page d'accueil",
      description: "Refais le haut",
      since: "depuis 5 min",
    });
    expect(v.free).toBeNull();
  });

  it("tâche en cours sans activité en direct : jamais « Libre »", () => {
    expect(view({ activity: undefined }).status).toEqual({ label: "En attente", live: false });
    expect(view({ activity: undefined, linked: false }).status).toEqual({
      label: "Ordinateur déconnecté",
      live: false,
    });
    expect(view({ linked: false }).status.label).toBe("Ordinateur déconnecté");
  });

  it("« depuis » vient du journal de cette tâche, jamais d'un autre", () => {
    expect(view({ journal: { taskId: "t1", startedAt: 2 * MIN } }).current?.since).toBe(
      "depuis 3 min",
    );
    expect(view({ journal: { taskId: "autre", startedAt: 2 * MIN } }).current?.since).toBe(
      "depuis 5 min",
    );
  });

  it("libre : aucune tâche en cours, dernières tâches triées avec durée connue", () => {
    const v = view({
      activity: undefined,
      tasks: [
        task({ id: "t1", status: "todo", updatedAt: 3 * MIN, title: "Interrompue" }),
        task({ id: "t2", status: "done", updatedAt: 2 * MIN, durationMs: 12 * MIN }),
        task({ id: "t3", status: "review", updatedAt: 1 * MIN }),
        task({ id: "t4", agentId: "autre", updatedAt: 9 * MIN }),
      ],
    });
    expect(v.status).toEqual({ label: "Libre", live: false });
    expect(v.current).toBeNull();
    expect(v.free?.message).toBe("Camille est disponible au Studio Web.");
    expect(v.free?.recent.map((r) => r.id)).toEqual(["t1", "t2", "t3"]);
    expect(v.free?.recent[1]).toMatchObject({ statusLabel: "terminée", duration: "12 min" });
    expect(v.free?.recent[2]?.duration).toBeNull();
  });

  it("limite les dernières tâches à 5", () => {
    const tasks = Array.from({ length: 8 }, (_, i) => task({ id: `x${i}`, status: "done" }));
    expect(view({ activity: undefined, tasks }).free?.recent).toHaveLength(5);
  });

  it("pied : tâches finies aujourd'hui et minutes quand elles sont connues", () => {
    const day = new Date(2026, 0, 10, 15).getTime();
    const v = view({
      now: day,
      tasks: [
        task({ id: "a", status: "done", updatedAt: day - MIN, durationMs: 41 * MIN }),
        task({ id: "b", status: "review", updatedAt: day - 2 * MIN }),
        task({ id: "c", status: "done", updatedAt: day - 3 * 24 * 60 * MIN }),
      ],
    });
    expect(v.footer).toBe("Aujourd'hui : 2 tâches finies · 41 min de travail");
  });

  it("pied : seulement le nombre quand aucune durée n'est connue", () => {
    const day = new Date(2026, 0, 10, 15).getTime();
    const v = view({
      now: day,
      tasks: [task({ id: "a", status: "done", updatedAt: day - MIN })],
    });
    expect(v.footer).toBe("Aujourd'hui : 1 tâche finie");
  });

  it("hors connexion, un agent en cours reste affiché avec un statut prudent", () => {
    expect(view({ linked: false }).status.live).toBe(false);
  });
});

describe("étape de workflow dans « En direct » (#75)", () => {
  it("la tâche en cours affiche l'étape du workflow que la composition lui donne", () => {
    const v = view({ tasks: [task({ workflowStep: "Workflow · étape 2 sur 3 : Relire" })] });
    expect(v.current?.workflowStep).toBe("Workflow · étape 2 sur 3 : Relire");
  });

  it("sans workflow : aucune étape", () => {
    expect(view().current?.workflowStep).toBeNull();
  });
});

describe("journalLine : accordé automatiquement (#298)", () => {
  it("ajoute la mention « accordé automatiquement » à l'appel d'outil marqué, et seulement à lui", () => {
    const entry: JournalEntry = { id: 1, at: 0, kind: "other", autoAllowed: true };
    expect(journalLine(entry).note).toBe("Accordé automatiquement");
    expect(journalLine({ ...entry, autoAllowed: undefined }).note).toBeUndefined();
  });
});

describe("journalLine", () => {
  const e = (over: Partial<JournalEntry>): JournalEntry => ({
    id: 1,
    at: 0,
    kind: "read",
    ...over,
  });
  it("décrit chaque type en mots simples", () => {
    expect(journalLine(e({ kind: "read", text: "a.ts" }))).toMatchObject({
      title: "Lit un fichier",
      detail: "a.ts",
    });
    expect(journalLine(e({ kind: "search", text: "x" })).title).toBe("Cherche dans le projet");
    expect(journalLine(e({ kind: "edit" })).title).toBe("Modifie un fichier");
    expect(journalLine(e({ kind: "command" })).title).toBe("Lance une commande");
    expect(journalLine(e({ kind: "web" })).title).toBe("Consulte un site");
    expect(journalLine(e({ kind: "message", text: "Salut" })).detail).toBe("« Salut »");
    expect(journalLine(e({ kind: "started" })).title).toBe("Démarre la tâche");
    expect(journalLine(e({ kind: "finished", outcome: "completed" })).title).toBe(
      "Termine la tâche",
    );
    expect(journalLine(e({ kind: "finished", outcome: "failed" })).title).toBe(
      "La tâche s'est arrêtée",
    );
  });
  it("demande d'autorisation et son issue", () => {
    const line = (outcome: "pending" | "allowed" | "denied" | "expired") =>
      journalLine(e({ kind: "permission", permission: { tool: "command", outcome } }));
    expect(line("allowed")).toMatchObject({
      title: "A demandé l'autorisation de lancer une commande",
      outcomeLabel: "autorisée",
    });
    expect(line("denied").outcomeLabel).toBe("refusée");
    expect(line("expired").outcomeLabel).toBe("expirée");
    expect(line("pending").outcomeLabel).toBe("en attente");
  });
});

describe("confirmation d'interruption", () => {
  it("textes", () => {
    expect(interruptQuestion("Camille")).toBe("Interrompre Camille ?");
    expect(interruptWarning("Camille", "Page d'accueil")).toContain(
      "Elle arrête « Page d'accueil » tout de suite.",
    );
    expect(interruptWarning("Camille", "x")).toContain("La tâche revient dans « À faire »");
    expect(INTERRUPT_CONFIRM_LABEL).toBe("Interrompre");
  });

  it("appelle interrupt avec l'agent et dit si l'ordinateur était relié", () => {
    const calls: string[] = [];
    const interrupt = (id: string) => (calls.push(id), true);
    expect(confirmInterrupt("a1", interrupt)).toEqual({ sent: true });
    expect(calls).toEqual(["a1"]);
    expect(confirmInterrupt("a1", () => false)).toEqual({
      sent: false,
      message: "Impossible d'interrompre : l'ordinateur n'est pas relié.",
    });
  });
});

describe("nextTabIndex", () => {
  it("flèches et boucle, Début/Fin", () => {
    expect(nextTabIndex(0, "ArrowRight", 2)).toBe(1);
    expect(nextTabIndex(1, "ArrowRight", 2)).toBe(0);
    expect(nextTabIndex(0, "ArrowLeft", 2)).toBe(1);
    expect(nextTabIndex(1, "Home", 2)).toBe(0);
    expect(nextTabIndex(0, "End", 2)).toBe(1);
    expect(nextTabIndex(0, "a", 2)).toBeNull();
  });
});

describe("interruptFocusTarget", () => {
  it("rend le focus au déclencheur, ou au titre du journal si la carte a disparu", () => {
    expect(interruptFocusTarget(true)).toBe("trigger");
    expect(interruptFocusTarget(false)).toBe("heading");
  });
});

describe("agentLiveView : limite d'utilisation (#15)", () => {
  it("agent en pause : statut « En pause : limite d'utilisation », sans voyant en direct", () => {
    const v = view({ paused: true, activity: undefined, tasks: [task({ status: "todo" })] });
    expect(v.status).toEqual({ label: "En pause : limite d'utilisation", live: false });
  });

  it("un agent libre n'est pas « en pause » : rien à reprendre", () => {
    const v = view({ paused: true, activity: undefined, tasks: [] });
    expect(v.status.label).toBe("Libre");
  });

  it("ajoute au pied le temps de travail et la part d'utilisation de l'agent", () => {
    const v = view({ dayLine: "Aujourd'hui : 1 h 12 de travail · 42 % de l'utilisation" });
    expect(v.footer).toBe("Aujourd'hui : 1 h 12 de travail · 42 % de l'utilisation");
  });
});

describe("« Interrompre » avant le démarrage (#467)", () => {
  it("n'est pas proposé tant que la session n'a pas démarré", () => {
    const waiting = view({ tasks: [task({ notStarted: true })], activity: undefined });
    expect(waiting.current?.interruptible).toBe(false);
  });

  it("reste proposé pour une tâche en pause : on peut l'abandonner (#423)", () => {
    const paused = view({ tasks: [task({ notStarted: true, paused: true })], activity: undefined });
    expect(paused.current).toMatchObject({ phase: "paused", interruptible: true });
  });

  it("est proposé une fois la session démarrée", () => {
    expect(view({ activity: undefined }).current?.interruptible).toBe(true);
  });

  it("est proposé dès que la session agit, même si l'exécution n'est pas encore relue", () => {
    expect(view({ tasks: [task({ notStarted: true })] }).current?.interruptible).toBe(true);
  });
});
