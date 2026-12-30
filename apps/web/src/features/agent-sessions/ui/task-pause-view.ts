import type { PausePhase, TaskPause } from "../domain/task-pause";

export interface TaskPauseViewInput extends Pick<TaskPause, "rejection" | "message"> {
  readonly name: string;
  readonly phase: PausePhase;
  /** L'assistant de l'ordinateur connaît la pause (v35) ; sinon le bouton est retiré, pas grisé. */
  readonly supported: boolean;
  readonly linked: boolean;
}

export interface TaskPauseView {
  readonly visible: boolean;
  readonly action: "pause" | "resume";
  readonly label: string;
  readonly enabled: boolean;
  /** Ce qui se passe, annoncé aux lecteurs d'écran. */
  readonly notice: string | null;
  readonly error: string | null;
}

const RESTART = "Le travail déjà fait dans les fichiers est conservé.";

function rejectionText(name: string, { command, reason }: NonNullable<TaskPause["rejection"]>) {
  if (command === "pause") {
    return reason === "attempt_mismatch"
      ? "La tâche a été relancée entre-temps : réessayez."
      : `${name} a terminé sa tâche : il n'y a plus rien à mettre en pause.`;
  }
  switch (reason) {
    case "capacity_reached":
      return "Toutes les places sont prises sur l'ordinateur : réessayez quand un agent aura fini.";
    case "project_changed":
      return `La reprise a échoué : le dossier du projet a changé. Abandonnez la tâche, puis relancez-la depuis le début. ${RESTART}`;
    case "not_paused":
      return `${name} travaille déjà sur cette tâche, ou finit de se mettre en pause : réessayez si la pause s'affiche.`;
    case "attempt_mismatch":
      return "La tâche a été relancée entre-temps : réessayez.";
    case "agent_mismatch":
      return `La reprise a échoué : cette pause ne correspond plus à ${name}. Abandonnez la tâche, puis relancez-la depuis le début. ${RESTART}`;
    case "task_finished":
      return `La reprise a échoué : la session de ${name} a expiré. Dans les tâches, choisissez « Remettre à faire » ; pour une étape de workflow, arrêtez le workflow. ${RESTART}`;
  }
}

const NOTICES: Readonly<Record<PausePhase, (name: string) => string | null>> = {
  working: () => null,
  pausing: (name) => `Mise en pause… L'action en cours de ${name} est arrêtée.`,
  paused: (name) =>
    `${name} est en pause et reprendra là où le travail s'est arrêté. L'action arrêtée par la pause peut être refaite.`,
  resuming: (name) => `${name} reprend sa tâche…`,
};

const LABELS: Readonly<Record<PausePhase, string>> = {
  working: "Mettre en pause",
  pausing: "Mise en pause…",
  paused: "Reprendre",
  resuming: "Reprise…",
};

/** Le bouton « Mettre en pause » / « Reprendre » et son message (#423), sans rien connaître de React. */
export function taskPauseView(input: TaskPauseViewInput): TaskPauseView {
  const { name, phase, supported, linked, rejection, message } = input;
  const settled = phase === "working" || phase === "paused";
  return {
    visible: supported || !linked,
    action: phase === "working" || phase === "pausing" ? "pause" : "resume",
    label: LABELS[phase],
    enabled: settled && linked && supported,
    notice: NOTICES[phase](name),
    error: message ?? (rejection ? rejectionText(name, rejection) : null),
  };
}
