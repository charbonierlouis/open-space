import { describe, expect, it } from "vitest";
import {
  agentFixture,
  agentGroupFixture,
  officeFixture,
  routineListingFixture,
  runHistoryFixture,
  taskFixture,
  workflowRunViewFixture,
} from "../../../testing/organisation-fixtures";
import type { CeoRequestEntry } from "../application/ceo-delegation";
import type { TaskFailure } from "../domain/task";
import { ceoFailureMessage } from "./ceo-view";
import {
  BOARD_TABS_BELOW,
  boardAvailability,
  boardLayout,
  resetDialog,
  clockLabel,
  currentTasks,
  dropDecision,
  reconcileOfficeFilter,
  taskBoardView,
  toActivityLine,
  type BoardLive,
  type CardView,
} from "./task-board-view";

const studio = officeFixture({ id: "a", name: "Studio Web" });
const data = officeFixture({ id: "b", name: "Équipe Data", slot: { x: 1, y: 0 } });
const rose = agentFixture({
  id: "rose",
  name: "Rose",
  officeId: "a",
  appearance: { color: "#e76f51" },
});
const camille = agentFixture({ id: "camille", name: "Camille", officeId: "a" });
const basile = agentFixture({ id: "basile", name: "Basile", officeId: "b" });
const agents = [rose, camille, basile];

const offline: BoardLive = {
  activities: {},
  permissions: [],
  disconnectedTaskIds: [],
  linked: true,
};
const live = (override: Partial<BoardLive> = {}): BoardLive => ({ ...offline, ...override });

const view = (
  tasks: Parameters<typeof taskBoardView>[0]["tasks"],
  options: { officeId?: string | null; live?: BoardLive } = {},
) =>
  taskBoardView({
    tasks,
    offices: [studio, data],
    agents,
    officeFilter: options.officeId ?? null,
    live: options.live ?? offline,
  });

const card = (
  tasks: Parameters<typeof view>[0],
  id: string,
  options?: Parameters<typeof view>[1],
) =>
  view(tasks, options)
    .columns.flatMap((column) => column.cards)
    .find((candidate) => candidate.id === id) as CardView;

const idea = taskFixture({
  id: "idea",
  title: "Tarifs",
  status: "backlog",
  agentId: null,
  officeId: "a",
});
const todo = (override = {}) =>
  taskFixture({
    id: "todo",
    title: "Formulaire",
    status: "todo",
    agentId: "rose",
    officeId: "a",
    ...override,
  });
const running = (override = {}) =>
  taskFixture({
    id: "run",
    title: "Accueil",
    status: "in_progress",
    agentId: "camille",
    officeId: "a",
    ...override,
  });

describe("carte d'une tâche dont l'agent attend une réponse (#328)", () => {
  const pendingQuestion = { text: "Quelle couleur ?", askedAt: 1, attemptId: "x" };

  it("montre la question et l'agent qui la pose, pas « Au travail »", () => {
    expect(card([running({ pendingQuestion })], "run")).toMatchObject({
      status: "in_progress",
      line: { tone: "waiting", text: "Attend votre réponse" },
      question: { agentId: "camille", title: "Question de Camille", text: "Quelle couleur ?" },
    });
    expect(card([running()], "run").question).toBeNull();
  });

  it("l'agent est libre pour ses autres tâches", () => {
    const next = todo({ agentId: "camille", createdAt: 2 });
    const cards = [running({ pendingQuestion }), next];
    expect(card(cards, "todo", { live: live({ linked: true }) }).line?.text).toBe(
      "Démarre dans un instant",
    );
  });
});

describe("taskBoardView : colonnes et nombres", () => {
  it("cinq colonnes dans l'ordre, avec leurs libellés grand public", () => {
    const { columns } = view([]);
    expect(columns.map((column) => [column.status, column.title, column.subtitle])).toEqual([
      ["backlog", "Boîte à idées", "Idées à préparer"],
      ["todo", "À faire", "Confiées, en attente"],
      ["in_progress", "En cours", "Ils y travaillent"],
      ["review", "À valider", "Résultat prêt"],
      ["done", "Terminé", "Validé"],
    ]);
  });

  it("compte les tâches par colonne et nomme chaque colonne pour les lecteurs d'écran", () => {
    const { columns } = view([
      idea,
      taskFixture({ id: "i2", status: "backlog", agentId: null }),
      todo(),
    ]);
    expect(columns.map((column) => column.count)).toEqual([2, 1, 0, 0, 0]);
    expect(columns[0]?.label).toBe("Boîte à idées, 2 tâches");
    expect(columns[1]?.label).toBe("À faire, 1 tâche");
    expect(columns[2]?.label).toBe("En cours, aucune tâche");
  });

  it("filtre par bureau : cartes et nombres suivent le filtre", () => {
    const tasks = [idea, taskFixture({ id: "d", status: "backlog", agentId: null, officeId: "b" })];
    const filtered = view(tasks, { officeId: "b" });
    expect(filtered.columns[0]?.cards.map((c) => c.id)).toEqual(["d"]);
    expect(filtered.columns[0]?.count).toBe(1);
  });

  it("puces de filtre : « Tous les bureaux » puis un bureau chacune, l'actif est pressé", () => {
    expect(view([], { officeId: "b" }).filters).toEqual([
      { officeId: null, label: "Tous les bureaux", pressed: false },
      { officeId: "a", label: "Studio Web", pressed: false },
      { officeId: "b", label: "Équipe Data", pressed: true },
    ]);
  });

  it("pas de puces avec un seul bureau (filtre inutile)", () => {
    const one = taskBoardView({
      tasks: [],
      offices: [studio],
      agents,
      officeFilter: null,
      live: offline,
    });
    expect(one.filters).toEqual([]);
  });

  it("trie : Backlog et À faire par ancienneté, Terminé du plus récent au plus ancien", () => {
    const { columns } = view([
      taskFixture({ id: "b2", status: "backlog", agentId: null, createdAt: 20 }),
      taskFixture({ id: "b1", status: "backlog", agentId: null, createdAt: 10 }),
      taskFixture({ id: "d1", status: "done", updatedAt: 100 }),
      taskFixture({ id: "d2", status: "done", updatedAt: 200 }),
    ]);
    expect(columns[0]?.cards.map((c) => c.id)).toEqual(["b1", "b2"]);
    expect(columns[4]?.cards.map((c) => c.id)).toEqual(["d2", "d1"]);
  });

  it("une tâche d'un bureau inconnu garde une carte (nom de bureau vide, pas de plantage)", () => {
    expect(card([taskFixture({ id: "x", officeId: "disparu" })], "x").officeName).toBe("");
  });
});

describe("taskBoardView : carte du Backlog et de À faire", () => {
  it("Backlog : « Confier à… », modifier, supprimer ; déplaçable ; aucun agent", () => {
    const c = card([idea], "idea");
    expect(c).toMatchObject({ officeName: "Studio Web", agent: null, line: null, draggable: true });
    expect(c.actions).toMatchObject({ assign: true, edit: true, remove: true, unassign: false });
  });

  it("À faire : l'agent apparaît (initiale, couleur), « Retirer l'agent » remplace « Confier à… »", () => {
    const c = card([todo()], "todo");
    expect(c.agent).toMatchObject({ name: "Rose", initial: "R", color: "#e76f51" });
    expect(c.actions).toMatchObject({ unassign: true, assign: false, edit: true });
  });

  it("« Démarre dès que Rose a fini » quand l'agent travaille déjà", () => {
    const c = card([todo(), running({ agentId: "rose", id: "r" })], "todo");
    expect(c.line).toEqual({ tone: "info", text: "Démarre dès que Rose a fini" });
  });

  it("« Démarre dès que Rose a fini » aussi quand une tâche plus ancienne attend Rose", () => {
    const c = card(
      [todo({ id: "t-new", createdAt: 5 }), todo({ id: "t-old", createdAt: 1 })],
      "t-new",
    );
    expect(c.line?.text).toBe("Démarre dès que Rose a fini");
    expect(
      card([todo({ id: "t-new", createdAt: 5 }), todo({ id: "t-old", createdAt: 1 })], "t-old").line
        ?.text,
    ).toBe("Démarre dans un instant");
  });

  it("« En attente : ordinateur à relier » quand l'ordinateur n'est pas relié", () => {
    const c = card([todo()], "todo", { live: live({ linked: false }) });
    expect(c.line).toEqual({ tone: "warning", text: "En attente : ordinateur à relier" });
  });

  it("« En attente : projet à choisir » quand le bureau n'a pas de projet (#138)", () => {
    const bare = officeFixture({ id: "a", name: "Studio Web", workingDirectory: "" });
    const c = taskBoardView({
      tasks: [todo()],
      offices: [bare, data],
      agents,
      officeFilter: null,
      live: offline,
    }).columns.flatMap((column) => column.cards)[0] as CardView;
    expect(c.line).toEqual({ tone: "warning", text: "En attente : projet à choisir" });
  });

  it("le projet manquant l'emporte sur « ordinateur à relier » (relier ne suffirait pas)", () => {
    const bare = officeFixture({ id: "a", name: "Studio Web", workingDirectory: "" });
    const c = taskBoardView({
      tasks: [todo()],
      offices: [bare, data],
      agents,
      officeFilter: null,
      live: live({ linked: false }),
    }).columns.flatMap((column) => column.cards)[0] as CardView;
    expect(c.line?.text).toBe("En attente : projet à choisir");
  });

  it("une tâche du Backlog d'un bureau sans projet n'attend rien", () => {
    const bare = officeFixture({ id: "a", name: "Studio Web", workingDirectory: "" });
    const c = taskBoardView({
      tasks: [idea],
      offices: [bare, data],
      agents,
      officeFilter: null,
      live: offline,
    }).columns.flatMap((column) => column.cards)[0] as CardView;
    expect(c.line).toBeNull();
  });

  it("relié et agent libre : « Démarre dans un instant »", () => {
    expect(card([todo()], "todo").line?.text).toBe("Démarre dans un instant");
  });
});

describe("taskBoardView : attente d'une place (#412)", () => {
  const place = "En attente d'une place (1 agent au travail, maximum 1)";
  const lineOf = (
    tasks: Parameters<typeof view>[0],
    id: string,
    override: Partial<BoardLive> = {},
    runs: Parameters<typeof taskBoardView>[0]["runs"] = {},
  ) =>
    taskBoardView({
      tasks,
      offices: [studio, data],
      agents,
      officeFilter: null,
      live: live({ maxAgents: 1, ...override }),
      runs,
    })
      .columns.flatMap((column) => column.cards)
      .find((candidate) => candidate.id === id)?.line;
  const step = (override = {}) => ({
    run: workflowRunViewFixture({ taskId: "run", awaitingDispatch: true, ...override }),
  });

  it("agent libre, places prises : dit combien travaillent et le maximum", () => {
    expect(lineOf([todo(), running()], "todo")).toEqual({ tone: "info", text: place });
    const two = [todo(), running(), running({ id: "r2", agentId: "basile", officeId: "b" })];
    expect(lineOf(two, "todo", { maxAgents: 2 })?.text).toBe(
      "En attente d'une place (2 agents au travail, maximum 2)",
    );
    // Limite baissée pendant le travail : les tâches en cours se terminent.
    expect(lineOf(two, "todo")?.text).toBe(
      "En attente d'une place (2 agents au travail, maximum 1)",
    );
  });

  it("reste une place, ou maximum inconnu : « Démarre dans un instant »", () => {
    expect(lineOf([todo(), running()], "todo", { maxAgents: 2 })?.text).toBe(
      "Démarre dans un instant",
    );
    expect(lineOf([todo(), running()], "todo", { maxAgents: undefined })?.text).toBe(
      "Démarre dans un instant",
    );
  });

  it("agent occupé : son message passe avant l'attente d'une place", () => {
    expect(lineOf([todo(), running({ agentId: "rose" })], "todo")?.text).toBe(
      "Démarre dès que Rose a fini",
    );
  });

  it("projet manquant et ordinateur à relier passent avant", () => {
    expect(lineOf([todo(), running()], "todo", { linked: false })?.text).toBe(
      "En attente : ordinateur à relier",
    );
  });

  it("pause « limite d'utilisation Claude » : son message passe avant l'agent et la place", () => {
    for (const agentId of ["rose", "camille"]) {
      expect(lineOf([todo(), running({ agentId })], "todo", { usagePaused: true })?.text).toBe(
        "Limite d'utilisation atteinte : reprise automatique à la remise à zéro.",
      );
    }
  });

  it("question ouverte et workflow en pause n'occupent ni place ni agent", () => {
    const asked = running({ pendingQuestion: { text: "?", askedAt: 1, attemptId: "x" } });
    expect(lineOf([todo(), asked], "todo")?.text).toBe("Démarre dans un instant");
    const paused = step({ status: "paused", awaitingDispatch: false });
    expect(lineOf([todo(), running()], "todo", {}, paused)?.text).toBe("Démarre dans un instant");
    expect(lineOf([todo(), running({ agentId: "rose" })], "todo", {}, paused)?.text).toBe(
      "Démarre dans un instant",
    );
  });

  it("étape de workflow en attente : dit qu'elle attend une place, et n'en occupe pas", () => {
    const other = running({ id: "autre", agentId: "basile", officeId: "b" });
    expect(lineOf([running(), other], "run", {}, step())).toEqual({ tone: "info", text: place });
    expect(lineOf([running(), todo()], "todo", {}, step())?.text).toBe("Démarre dans un instant");
    // Une place est libre : la ligne du workflow (« attend d'être lancée ») suffit.
    expect(lineOf([running(), other], "run", { maxAgents: 2 }, step())).toBeNull();
    // Ordinateur déconnecté : inchangé.
    expect(lineOf([running(), other], "run", { disconnectedTaskIds: ["run"] }, step())?.text).toBe(
      "Ordinateur déconnecté",
    );
  });
});

describe("taskBoardView : outils indisponibles d'une tâche (#117)", () => {
  const unavailable = {
    run: [
      { toolId: "slack", name: "Slack", text: "À relier" },
      { toolId: "docs", name: "Documentation", text: "Jeton expiré" },
    ],
  };

  it("la carte liste les outils que la session n'a pas pu charger", () => {
    const c = card([running()], "run", { live: live({ unavailableTools: unavailable }) });
    expect(c.unavailableTools).toEqual(unavailable.run);
  });

  it("une autre tâche n'est pas concernée, ni une carte sans information", () => {
    expect(
      card([running({ id: "autre" })], "autre", { live: live({ unavailableTools: unavailable }) })
        .unavailableTools,
    ).toEqual([]);
    expect(card([running()], "run").unavailableTools).toEqual([]);
  });

  it("le constat s'efface quand la tâche n'est plus en cours (terminée ou à refaire)", () => {
    const c = card([running({ status: "done" })], "run", {
      live: live({ unavailableTools: unavailable }),
    });
    expect(c.unavailableTools).toEqual([]);
  });
});

describe("taskBoardView : carte En cours", () => {
  it("affiche l'activité en direct de l'agent pour cette tâche", () => {
    const c = card([running()], "run", {
      live: live({
        activities: { camille: { agentId: "camille", taskId: "run", activity: "editing" } },
      }),
    });
    expect(c.line).toEqual({ tone: "live", text: "Écrit du code…" });
  });

  it("ignore l'activité d'une autre tâche du même agent", () => {
    const c = card([running()], "run", {
      live: live({
        activities: { camille: { agentId: "camille", taskId: "autre", activity: "editing" } },
      }),
    });
    expect(c.line).toEqual({ tone: "live", text: "Au travail…" });
  });

  it("« ✋ Attend votre accord » quand une demande de permission attend pour la tâche", () => {
    const c = card([running()], "run", {
      live: live({ permissions: [{ agentId: "camille", taskId: "run" }] }),
    });
    expect(c.line).toEqual({ tone: "waiting", text: "✋ Attend votre accord" });
  });

  it("« Ordinateur déconnecté » l'emporte sur l'activité, avec « Remettre à faire »", () => {
    const c = card([running()], "run", {
      live: live({
        linked: false,
        disconnectedTaskIds: ["run"],
        activities: { camille: { agentId: "camille", taskId: "run", activity: "reading" } },
      }),
    });
    expect(c.line).toEqual({ tone: "alert", text: "Ordinateur déconnecté" });
    expect(c.actions.reset).toBe(true);
  });

  it("« Remettre à faire » est proposé (menu) sur toute tâche en cours, jamais ailleurs", () => {
    expect(card([running()], "run").actions).toMatchObject({
      reset: true,
      remove: false,
      edit: false,
    });
    expect(card([idea], "idea").actions.reset).toBe(false);
  });
});

describe("taskBoardView : étiquettes d'activité", () => {
  it.each([
    ["thinking", "Réfléchit…"],
    ["reading", "Lit les fichiers…"],
    ["editing", "Écrit du code…"],
    ["running_command", "Lance une commande…"],
    ["waiting_permission", "✋ Attend votre accord"],
    ["idle", "Au travail…"],
    ["done", "Termine…"],
    ["error", "Rencontre un problème…"],
  ] as const)("%s → %s", (activity, text) => {
    expect(toActivityLine(activity).text).toBe(text);
  });
});

describe("taskBoardView : motifs d'échec lisibles et « Relancer »", () => {
  const failed = (failure: TaskFailure) => card([todo({ failure })], "todo");

  it("échec : motif en mots simples et « Relancer »", () => {
    const c = failed({ kind: "failed", reason: "max_turns", message: "max" });
    expect(c.line).toEqual({
      tone: "alert",
      text: "S'est arrêté : trop d'étapes sans conclure.",
    });
    expect(c.actions.retry).toBe(true);
  });

  it("limite d'utilisation atteinte : en mots simples, reprise automatique, pas de « Relancer »", () => {
    const c = failed({ kind: "failed", reason: "usage_limit", message: "limite" });
    expect(c.line).toEqual({
      tone: "info",
      text: "Limite d'utilisation atteinte : reprise automatique à la remise à zéro.",
    });
    expect(c.actions.retry).toBe(false);
  });

  it("Claude non connecté (#216) : un échec, pas une pause ; « Relancer » et invitation à se connecter", () => {
    const c = failed({ kind: "failed", reason: "not_signed_in", message: "déconnecté" });
    expect(c.line).toEqual({
      tone: "alert",
      text: "Claude n'est pas connecté sur cet ordinateur.",
    });
    expect(c.actions.retry).toBe(true);
    expect(c.needsClaudeLogin).toBe(true);
  });

  it("les autres échecs n'invitent pas à se connecter à Claude", () => {
    const c = failed({ kind: "failed", reason: "execution_error", message: "boom" });
    expect(c.needsClaudeLogin).toBe(false);
  });

  it("interrompue et erreur d'exécution", () => {
    expect(failed({ kind: "failed", reason: "interrupted", message: "" }).line?.text).toBe(
      "Interrompue avant la fin.",
    );
    expect(failed({ kind: "failed", reason: "execution_error", message: "boom" }).line?.text).toBe(
      "Un problème est survenu pendant le travail.",
    );
  });

  it("refus passager (agent occupé) : nouvel essai automatique, pas de « Relancer »", () => {
    const c = failed({ kind: "rejected", reason: "agent_busy", message: "occupé" });
    expect(c.line).toEqual({
      tone: "info",
      text: "Rose est occupé(e) : nouvel essai automatique.",
    });
    expect(c.actions.retry).toBe(false);
  });

  it("refus passager (trop d'agents au travail)", () => {
    expect(failed({ kind: "rejected", reason: "capacity_reached", message: "" }).line?.text).toBe(
      "Trop d'agents au travail : nouvel essai automatique.",
    );
  });

  it("refus bloquant (dossier inaccessible, #161) : « Relancer » proposé", () => {
    const c = failed({ kind: "rejected", reason: "invalid_working_directory", message: "x" });
    expect(c.line).toEqual({
      tone: "alert",
      text: "Dossier du projet inaccessible : il doit se trouver dans le dossier de travail de l'ordinateur.",
    });
    expect(c.actions.retry).toBe(true);
  });

  it("commande refusée (#466) : le motif de l'ordinateur et « Relancer »", () => {
    const c = failed({ kind: "rejected", reason: "invalid_command", message: "prompt requis." });
    expect(c.line).toEqual({
      tone: "alert",
      text: "L'ordinateur a refusé cette tâche : prompt requis.",
    });
    expect(c.actions.retry).toBe(true);
  });

  it("commande refusée : le préfixe technique du bridge n'est pas montré", () => {
    const message = "commande invalide : task.assign : prompt requis";
    const c = failed({ kind: "rejected", reason: "invalid_command", message });
    expect(c.line?.text).toBe("L'ordinateur a refusé cette tâche : prompt requis.");
  });

  it("commande refusée sans motif : la phrase reste lisible", () => {
    const c = failed({ kind: "rejected", reason: "invalid_command", message: "  " });
    expect(c.line?.text).toBe("L'ordinateur a refusé cette tâche.");
  });

  it("commande refusée : un motif long est coupé, le balisage reste du texte", () => {
    const c = failed({
      kind: "rejected",
      reason: "invalid_command",
      message: `<b>${"mot ".repeat(100)}</b>`,
    });
    const text = c.line?.text ?? "";
    expect(text).toContain("<b>mot");
    expect(text.endsWith("…")).toBe(true);
    expect(text.length).toBeLessThan(200);
  });

  it("déjà en cours sur l'ordinateur (refus) : texte propre à ce motif", () => {
    const c = failed({ kind: "rejected", reason: "task_already_running", message: "x" });
    expect(c.line).toEqual({
      tone: "alert",
      text: "L'ordinateur exécute déjà cette tâche.",
    });
  });

  it("session perdue : explication et « Relancer »", () => {
    const c = failed({ kind: "lost", message: "perdu" });
    expect(c.line).toEqual({
      tone: "alert",
      text: "La session a été perdue (ordinateur déconnecté).",
    });
    expect(c.actions.retry).toBe(true);
  });

  it("tourne déjà sur l'ordinateur : attente, pas de « Relancer »", () => {
    const c = failed({ kind: "running_elsewhere", message: "", since: 1 });
    expect(c.line).toEqual({
      tone: "warning",
      text: "Tourne déjà sur l'ordinateur : en attente de sa fin.",
    });
    expect(c.actions.retry).toBe(false);
  });

  it("le motif d'échec l'emporte sur « ordinateur à relier »", () => {
    const c = card([todo({ failure: { kind: "lost", message: "" } })], "todo", {
      live: live({ linked: false }),
    });
    expect(c.line?.tone).toBe("alert");
  });
});

describe("taskBoardView : À valider et Terminé", () => {
  const review = taskFixture({
    id: "rev",
    status: "review",
    agentId: "rose",
    officeId: "a",
    result: "Fait",
  });

  it("À valider : « Voir le résultat », pas de glisser-déposer", () => {
    const c = card([review], "rev");
    expect(c.actions.viewResult).toBe(true);
    expect(c.draggable).toBe(false);
  });

  it("Terminé : atténuée, avec l'heure de fin", () => {
    const at = new Date(2026, 0, 5, 10, 12).getTime();
    const c = card(
      [taskFixture({ id: "d", status: "done", agentId: "rose", officeId: "a", updatedAt: at })],
      "d",
    );
    expect(c.dimmed).toBe(true);
    expect(c.doneAt).toBe("10 h 12");
    expect(c.actions).toMatchObject({ remove: true, viewResult: false, edit: false });
  });

  it("les autres colonnes ne sont pas atténuées", () => {
    expect(card([idea], "idea")).toMatchObject({ dimmed: false, doneAt: null });
  });
});

describe("clockLabel : heure du jour en français", () => {
  it("« 9 h 40 » et « 10 h 05 » (minutes sur deux chiffres)", () => {
    expect(clockLabel(new Date(2026, 0, 5, 9, 40).getTime())).toBe("9 h 40");
    expect(clockLabel(new Date(2026, 0, 5, 10, 5).getTime())).toBe("10 h 05");
  });
});

describe("dropDecision : où une carte peut être déposée", () => {
  it("Backlog → À faire : choisir l'agent", () => {
    expect(dropDecision("backlog", "todo")).toEqual({ kind: "choose-agent" });
  });

  it("À faire → Backlog : retirer l'agent", () => {
    expect(dropDecision("todo", "backlog")).toEqual({ kind: "unassign" });
  });

  it("même colonne : rien", () => {
    expect(dropDecision("todo", "todo")).toEqual({ kind: "ignore" });
  });

  it("toute autre colonne est refusée avec une explication", () => {
    expect(dropDecision("backlog", "done")).toEqual({
      kind: "refused",
      message:
        "Une carte ne se déplace que de la boîte à idées vers « À faire » (pour la confier) ou en sens inverse. Le reste suit le travail des agents.",
    });
    expect(dropDecision("in_progress", "todo").kind).toBe("refused");
  });
});

describe("reconcileOfficeFilter : le bureau filtré a disparu", () => {
  it("garde le filtre d'un bureau présent, l'oublie sinon", () => {
    expect(reconcileOfficeFilter("a", [studio, data])).toBe("a");
    expect(reconcileOfficeFilter("zzz", [studio, data])).toBeNull();
    expect(reconcileOfficeFilter(null, [studio])).toBeNull();
  });
});

describe("boardLayout : onglets sous 820 px", () => {
  it("colonnes à partir de 820 px, onglets en dessous", () => {
    expect(BOARD_TABS_BELOW).toBe(820);
    expect(boardLayout(1280)).toBe("columns");
    expect(boardLayout(820)).toBe("columns");
    expect(boardLayout(819)).toBe("tabs");
    expect(boardLayout(390)).toBe("tabs");
  });
});

describe("taskBoardView : tâche qui tourne déjà ailleurs", () => {
  const elsewhere = todo({
    failure: { kind: "running_elsewhere", message: "m", since: 1 } as TaskFailure,
  });

  it("ni « Retirer l'agent » ni glisser vers le Backlog : le serveur refuserait", () => {
    const c = card([elsewhere], "todo");
    expect(c.actions.unassign).toBe(false);
    expect(c.draggable).toBe(false);
  });

  it("ni « Supprimer » : le serveur refuserait, la session tourne encore", () => {
    expect(card([elsewhere], "todo").actions.remove).toBe(false);
    expect(card([todo()], "todo").actions.remove).toBe(true);
  });

  it("l'agent est occupé : une autre de ses tâches à faire attend la fin, comme pour une tâche en cours", () => {
    const other = todo({ id: "autre", createdAt: 5 });
    const blocked = todo({
      id: "bloquee",
      createdAt: 9,
      failure: { kind: "running_elsewhere", message: "m", since: 1 } as TaskFailure,
    });
    expect(card([other, blocked], "autre").line).toEqual({
      tone: "info",
      text: "Démarre dès que Rose a fini",
    });
  });

  it("une tâche plus ancienne qui tourne ailleurs fait aussi attendre la suivante", () => {
    const old = todo({
      id: "vieille",
      createdAt: 1,
      failure: { kind: "running_elsewhere", message: "m", since: 1 } as TaskFailure,
    });
    const next = todo({ id: "suivante", createdAt: 5, agentId: "rose" });
    expect(card([old, next], "suivante").line?.text).toBe("Démarre dès que Rose a fini");
  });

  it("une tâche qui tourne ailleurs chez un autre agent ne fait pas attendre Rose", () => {
    const other = todo({
      id: "ailleurs",
      agentId: "camille",
      failure: { kind: "running_elsewhere", message: "m", since: 1 } as TaskFailure,
    });
    expect(card([other, todo()], "todo").line?.text).toBe("Démarre dans un instant");
  });

  it("une tâche à faire ordinaire reste retirable et glissable", () => {
    const c = card([todo()], "todo");
    expect(c.actions.unassign).toBe(true);
    expect(c.draggable).toBe(true);
  });
});

describe("boardAvailability : état du tableau selon l'Organisation et les tâches", () => {
  it("chargement et indisponibilité de l'Organisation passent avant tout", () => {
    expect(boardAvailability("loading", "ready")).toBe("loading");
    expect(boardAvailability("unavailable", "ready")).toBe("unavailable");
  });

  it("Organisation prête mais tâches indisponibles : le tableau est indisponible (Réessayer)", () => {
    expect(boardAvailability("ready", "unavailable")).toBe("unavailable");
  });

  it("Organisation et tâches prêtes : le tableau s'affiche", () => {
    expect(boardAvailability("ready", "ready")).toBe("ready");
  });
});

describe("tâches confiées au CEO (#88)", () => {
  const ceoOffice = officeFixture({
    id: "co",
    kind: "ceo",
    name: "Bureau du CEO",
    slot: { x: 2, y: 0 },
  });
  const ceo = agentFixture({ id: "ceo", kind: "ceo", name: "CEO", officeId: "co" });
  const brief = { id: "t1", title: "Corriger", description: "" };
  const ceoInfo = (requests: Record<string, CeoRequestEntry> = {}) => ({
    officeId: "co",
    agentId: "ceo",
    requests,
  });
  const ceoView = (tasks: Parameters<typeof view>[0], requests?: Record<string, CeoRequestEntry>) =>
    taskBoardView({
      tasks,
      offices: [studio, data, ceoOffice],
      agents: [...agents, ceo],
      officeFilter: null,
      live: offline,
      ceo: ceoInfo(requests),
    })
      .columns.flatMap((column) => column.cards)
      .find((candidate) => candidate.id === "t1") as CardView;
  const withCeo = taskFixture({ id: "t1", status: "todo", officeId: "co", agentId: "ceo" });

  it("en attente de la décision : ni « Démarre dans un instant », ni retrait de l'agent, ni glisser", () => {
    const c = ceoView([withCeo]);
    expect(c.line).toEqual({ tone: "info", text: "En attente de la décision du CEO" });
    expect(c.actions.unassign).toBe(false);
    expect(c.draggable).toBe(false);
    expect(c.ceo.action).toEqual({ kind: "ask", label: "Confier au CEO" });
  });

  it("une tâche du Backlog du bureau du CEO se confie au CEO, pas à un agent", () => {
    const c = ceoView([
      taskFixture({ id: "t1", status: "backlog", officeId: "co", agentId: null }),
    ]);
    expect(c.actions.assign).toBe(false);
    expect(c.ceo.action).toEqual({ kind: "ask", label: "Confier au CEO" });
  });

  it("le CEO réfléchit : la ligne le dit, aucun bouton", () => {
    const c = ceoView([withCeo], { t1: { phase: "thinking", taskId: "t1", brief } });
    expect(c.line).toEqual({ tone: "live", text: "Le CEO réfléchit…" });
    expect(c.ceo.action).toBeNull();
  });

  it("proposition : ouvre la proposition", () => {
    const c = ceoView([withCeo], {
      t1: {
        phase: "proposal",
        taskId: "t1",
        brief,
        decision: { kind: "assign", agentId: "camille", reason: "ok" },
        team: [],
        error: null,
      },
    });
    expect(c.ceo.action).toEqual({ kind: "open", label: "Voir la proposition du CEO" });
  });

  it("échec : la ligne dit le problème, le bouton ouvre le repli", () => {
    const c = ceoView([withCeo], {
      t1: { phase: "failed", taskId: "t1", brief, failure: "timeout" },
    });
    expect(c.line?.tone).toBe("alert");
    expect(c.ceo.action).toEqual({ kind: "open", label: "Que faire ?" });
  });

  it("échec faute de connexion à Claude (#216) : la carte invite à se connecter", () => {
    const c = ceoView([withCeo], {
      t1: { phase: "failed", taskId: "t1", brief, failure: "not_signed_in" },
    });
    expect(c.line).toEqual({ tone: "alert", text: ceoFailureMessage("not_signed_in") });
    expect(c.needsClaudeLogin).toBe(true);
    expect(
      ceoView([withCeo], { t1: { phase: "failed", taskId: "t1", brief, failure: "timeout" } })
        .needsClaudeLogin,
    ).toBe(false);
  });

  it("une tâche confiée garde la décision du CEO dans son détail", () => {
    const c = ceoView([
      taskFixture({
        id: "t1",
        status: "todo",
        officeId: "a",
        agentId: "camille",
        ceoDecision: {
          agentId: "camille",
          reason: "Front.",
          reformulatedPrompt: "Corrige.",
          source: "ceo",
          decidedAt: 1,
        },
      }),
    ]);
    expect(c.decision).toEqual({
      headline: "Confiée par le CEO à Camille",
      reason: "Pourquoi : Front.",
      prompt: "Corrige.",
    });
    expect(c.ceo.action).toBeNull();
    expect(c.line?.text).not.toContain("CEO");
  });

  it("après une réaffectation à un autre agent, la trace ne dit plus « Confiée à » l'ancien", () => {
    const c = ceoView([
      taskFixture({
        id: "t1",
        status: "todo",
        officeId: "a",
        agentId: "boris",
        ceoDecision: {
          agentId: "camille",
          reason: "Front.",
          reformulatedPrompt: "Corrige.",
          source: "ceo",
          decidedAt: 1,
        },
      }),
    ]);
    expect(c.decision).toBeNull();
  });

  it("une tâche ordinaire n'est pas touchée", () => {
    const c = ceoView([
      taskFixture({ id: "t1", status: "todo", officeId: "a", agentId: "camille" }),
    ]);
    expect(c.decision).toBeNull();
    expect(c.ceo.action).toBeNull();
    expect(c.actions.unassign).toBe(true);
  });

  it("sans information sur le CEO, le tableau reste celui d'avant", () => {
    expect(card([withCeo], "t1").ceo).toEqual({ action: null });
  });
});

describe("workflows sur le tableau (#75)", () => {
  const runFor = (taskId: string, override = {}) =>
    workflowRunViewFixture({
      taskId,
      steps: workflowRunViewFixture().steps.map((step) => ({ ...step, agentId: "camille" })),
      history: [runHistoryFixture({ agentId: "camille" })],
      ...override,
    });
  const withRuns = (
    tasks: Parameters<typeof view>[0],
    runs: Record<string, unknown>,
    override: Partial<BoardLive> = {},
  ) =>
    taskBoardView({
      tasks,
      offices: [studio, data],
      agents,
      officeFilter: null,
      live: live(override),
      runs: runs as never,
    })
      .columns.flatMap((column) => column.cards)
      .find((candidate) => candidate.id === tasks[0]!.id) as CardView;

  it("workflow lancé par un agent : « Workflow lancé par <agent> » sur la carte, rien sinon (#213)", () => {
    const by = { agentId: "camille", sourceTaskId: "src", requestId: "r" };
    expect(withRuns([running()], { run: runFor("run", { startedByAgent: by }) }).startedBy).toBe(
      "Workflow lancé par Camille",
    );
    expect(withRuns([running()], { run: runFor("run") }).startedBy).toBeNull();
    expect(withRuns([running()], {}).startedBy).toBeNull();
  });

  it("« Confier à un workflow… » sur le Backlog et À faire, pas ailleurs", () => {
    expect(card([idea], "idea").actions.useWorkflow).toBe(true);
    expect(card([todo()], "todo").actions.useWorkflow).toBe(true);
    expect(card([running()], "run").actions.useWorkflow).toBe(false);
    expect(card([taskFixture({ id: "v", status: "review" })], "v").actions.useWorkflow).toBe(false);
  });

  it("pas de workflow pour une tâche qui tourne déjà ailleurs", () => {
    const elsewhere = todo({ failure: { kind: "running_elsewhere", message: "x", since: 1 } });
    expect(card([elsewhere], "todo").actions.useWorkflow).toBe(false);
  });

  it("une tâche en cours dans un workflow : l'étape, son agent, le tour n/N sur la carte", () => {
    const c = withRuns([running()], { run: runFor("run", { loops: 1 }) });
    expect(c.workflow).toEqual({
      tone: "live",
      text: "Étape 1 sur 3 : Écrire · Camille · Tour de correction 1/3",
    });
    expect(c.actions.viewWorkflow).toBe(true);
  });

  it("sans exécution connue : rien de plus sur la carte", () => {
    const c = card([running()], "run");
    expect(c.workflow).toBeNull();
    expect(c.actions.viewWorkflow).toBe(false);
  });

  it("« Remettre à faire » disparaît tant que le workflow est actif (le serveur le refuse)", () => {
    expect(card([running()], "run").actions.reset).toBe(true);
    expect(withRuns([running()], { run: runFor("run") }).actions.reset).toBe(false);
    const stopped = runFor("run", { status: "stopped", stopReason: "user" });
    expect(withRuns([running()], { run: stopped }).actions.reset).toBe(true);
  });

  it("en pause ou en attente de départ : la ligne d'activité (« Au travail… ») n'est plus affichée", () => {
    const paused = withRuns([running()], {
      run: runFor("run", { status: "paused", pauseMessage: "Interrompue." }),
    });
    expect(paused.line).toBeNull();
    expect(paused.workflow?.tone).toBe("alert");
    const awaiting = withRuns([running()], { run: runFor("run", { awaitingDispatch: true }) });
    expect(awaiting.line).toBeNull();
    expect(awaiting.workflow?.tone).toBe("info");
    // Session en cours : l'activité reste visible (attente d'accord comprise).
    expect(withRuns([running()], { run: runFor("run") }).line).toEqual({
      tone: "live",
      text: "Au travail…",
    });
  });

  const reserved = (override = {}) => ({ run: runFor("run", { launched: false, ...override }) });
  const starting = { tone: "info", text: "Démarrage sur l'ordinateur…" };

  it("étape réservée mais pas démarrée (#467) : « Démarrage sur l'ordinateur… »", () => {
    expect(withRuns([running()], reserved()).line).toEqual(starting);
  });

  it.each(["idle", "done", "error"] as const)(
    "étape réservée : une activité « %s » restée de l'étape précédente ne compte pas",
    (activity) => {
      const activities = { camille: { agentId: "camille", taskId: "run", activity } };
      expect(withRuns([running()], reserved(), { activities }).line).toEqual(starting);
    },
  );

  it("étape réservée : l'activité de la session s'affiche dès qu'elle arrive", () => {
    const activities = {
      camille: { agentId: "camille", taskId: "run", activity: "thinking" as const },
    };
    expect(withRuns([running()], reserved(), { activities }).line?.text).toBe("Réfléchit…");
  });

  it("étape réservée, ordinateur déconnecté : le texte ne change pas", () => {
    const override = { disconnectedTaskIds: ["run"] };
    expect(withRuns([running()], reserved(), override).line?.text).toBe("Ordinateur déconnecté");
  });

  it("une tâche en cours dont la dernière exécution est finie (redemandée puis refaite hors workflow) : pas de suivi", () => {
    const finished = runFor("run", {
      status: "stopped",
      stopReason: "too_many_loops",
      current: false,
    });
    const c = withRuns([running()], { run: finished });
    expect(c.actions.viewWorkflow).toBe(false);
    expect(c.workflow).toBeNull();
  });

  it("à valider après un workflow : le suivi est dans la fenêtre du résultat, pas un second bouton", () => {
    const review = taskFixture({ id: "v", status: "review", agentId: "camille", officeId: "a" });
    const c = withRuns([review], {
      v: runFor("v", { status: "stopped", stopReason: "too_many_loops" }),
    });
    expect(c.actions.viewWorkflow).toBe(false);
    expect(c.workflow).toBeNull();
  });
});

describe("taskBoardView : tâche issue d'une routine (#122)", () => {
  const link = { routineId: "routine-1", dueAt: 5, manual: false };
  const cardOf = (routines: Parameters<typeof taskBoardView>[0]["routines"], manual = false) =>
    taskBoardView({
      tasks: [
        taskFixture({ id: "t", status: "todo", officeId: "a", routine: { ...link, manual } }),
      ],
      offices: [studio],
      agents,
      officeFilter: null,
      live: offline,
      routines,
    }).columns.flatMap((column) => column.cards)[0]!;

  it("porte le badge ↻ et « Routine · chaque lundi à 8:00 », avec le lien vers la routine", () => {
    const card = cardOf({ "routine-1": routineListingFixture() });
    expect(card.routine).toEqual({
      routineId: "routine-1",
      label: "Routine · chaque lundi à 8:00",
    });
  });

  it("une exécution lancée à la main le dit", () => {
    expect(cardOf({ "routine-1": routineListingFixture() }, true).routine?.label).toBe(
      "Routine · lancée à la main",
    );
  });

  it("une routine pas encore chargée garde le lien, sans résumé", () => {
    expect(cardOf({}).routine).toEqual({ routineId: "routine-1", label: "Routine" });
    expect(cardOf(undefined).routine).toEqual({ routineId: "routine-1", label: "Routine" });
  });

  it("une tâche saisie à la main n'a pas de routine", () => {
    const card = taskBoardView({
      tasks: [taskFixture({ id: "t", status: "todo", officeId: "a" })],
      offices: [studio],
      agents,
      officeFilter: null,
      live: offline,
    }).columns.flatMap((column) => column.cards)[0]!;
    expect(card.routine).toBeNull();
  });
});

describe("taskBoardView : tâche créée par un agent (#212)", () => {
  const by = (sourceTaskId: string) => ({
    agentId: "ada",
    sourceTaskId,
    depth: 1,
    requestId: `req-${sourceTaskId}`,
  });
  const cardsOf = (tasks: ReturnType<typeof taskFixture>[]) =>
    taskBoardView({
      tasks,
      offices: [studio],
      agents: [...agents, agentFixture({ id: "ada", name: "Ada", officeId: "a" })],
      officeFilter: null,
      live: offline,
    }).columns.flatMap((column) => column.cards);

  it("porte le badge « Créée par <agent> » et rien sur une tâche saisie à la main", () => {
    const [source, child] = [
      taskFixture({ id: "src", status: "in_progress", officeId: "a" }),
      taskFixture({ id: "child", status: "todo", officeId: "a", createdByAgent: by("src") }),
    ];
    const cards = cardsOf([source!, child!]);
    expect(cards.find((c) => c.id === "child")?.createdBy).toBe("Créée par Ada");
    expect(cards.find((c) => c.id === "src")?.createdBy).toBeNull();
  });

  it("la tâche source liste les tâches créées depuis elle", () => {
    const cards = cardsOf([
      taskFixture({ id: "src", status: "in_progress", officeId: "a" }),
      taskFixture({
        id: "child",
        title: "Relire",
        status: "todo",
        officeId: "a",
        createdByAgent: by("src"),
      }),
    ]);
    expect(cards.find((c) => c.id === "src")?.createdTasks).toEqual([
      { id: "child", title: "Relire", statusLabel: "À faire" },
    ]);
    expect(cards.find((c) => c.id === "child")?.createdTasks).toEqual([]);
  });
});

describe("taskBoardView : tâches créées indexées (#212)", () => {
  it("le résultat est celui de createdTasksView, sur un grand tableau", () => {
    const tasks = [
      taskFixture({ id: "src", status: "in_progress", officeId: "a" }),
      ...Array.from({ length: 300 }, (_, i) =>
        taskFixture({
          id: `c${i}`,
          status: "todo",
          officeId: "a",
          createdAt: i,
          createdByAgent: { agentId: "ada", sourceTaskId: "src", depth: 1, requestId: `r${i}` },
        }),
      ),
    ];
    const cards = taskBoardView({
      tasks,
      offices: [studio],
      agents,
      officeFilter: null,
      live: offline,
    }).columns.flatMap((column) => column.cards);
    const src = cards.find((c) => c.id === "src")!;
    expect(src.createdTasks).toHaveLength(300);
    expect(src.createdTasks[0]?.id).toBe("c0");
    expect(cards.find((c) => c.id === "c1")?.createdTasks).toEqual([]);
  });
});

describe("tâche confiée à un groupe (#416)", () => {
  const devs = agentGroupFixture({
    id: "g",
    officeId: "a",
    name: "Développeurs",
    memberIds: ["rose", "camille"],
  });
  const waiting = (override = {}) => todo({ agentId: null, groupId: "g", ...override });
  const groupCard = (
    tasks: Parameters<typeof view>[0],
    options: { groups?: (typeof devs)[]; live?: BoardLive; id?: string } = {},
  ) =>
    taskBoardView({
      tasks,
      offices: [studio, data],
      agents,
      groups: options.groups ?? [devs],
      officeFilter: null,
      live: options.live ?? offline,
    })
      .columns.flatMap((column) => column.cards)
      .find((candidate) => candidate.id === (options.id ?? "todo")) as CardView;
  const busyWith = (agentId: string, override = {}) =>
    running({ id: `run-${agentId}`, agentId, createdAt: 0, ...override });

  it("le groupe d'abord, puis l'agent et son groupe", () => {
    expect(groupCard([waiting()])).toMatchObject({ assignee: "Groupe Développeurs", agent: null });
    expect(groupCard([running({ agentId: "rose", groupId: "g" })], { id: "run" })).toMatchObject({
      assignee: "Rose · Développeurs",
      agent: { name: "Rose" },
    });
    expect(groupCard([todo()])).toMatchObject({ assignee: "Rose" });
    expect(groupCard([idea], { id: "idea" }).assignee).toBeNull();
  });

  it("un membre libre : départ immédiat ; aucun : attente d'un agent du groupe", () => {
    expect(groupCard([waiting(), busyWith("rose")]).line).toEqual({
      tone: "info",
      text: "Démarre dans un instant",
    });
    expect(groupCard([waiting(), busyWith("rose"), busyWith("camille")]).line).toEqual({
      tone: "info",
      text: "En attente d'un agent du groupe",
    });
  });

  it("le seul membre libre est pris par une tâche plus ancienne : la suivante attend", () => {
    const older = waiting({ id: "older", createdAt: 1 });
    const newer = waiting({ createdAt: 2 });
    const tasks = [newer, older, busyWith("rose")];
    expect(groupCard(tasks, { id: "older" }).line?.text).toBe("Démarre dans un instant");
    expect(groupCard(tasks).line?.text).toBe("En attente d'un agent du groupe");
  });

  it("un membre libre mais plus de place : le message des places (#412)", () => {
    expect(
      groupCard([waiting(), busyWith("rose")], { live: live({ maxAgents: 1 }) }).line?.text,
    ).toBe("En attente d'une place (1 agent au travail, maximum 1)");
  });

  it("groupe vidé : le motif et quoi faire, avant toute autre attente", () => {
    const empty = { ...devs, memberIds: [] };
    for (const state of [offline, live({ linked: false }), live({ usagePaused: true })]) {
      expect(groupCard([waiting()], { groups: [empty], live: state }).line).toEqual({
        tone: "warning",
        text: "Groupe vide : ajoutez un agent ou choisissez un autre destinataire.",
      });
    }
  });

  it("groupes pas encore lus : jamais annoncé vide", () => {
    expect(groupCard([waiting()], { groups: [] })).toMatchObject({
      assignee: "Groupe",
      line: { text: "En attente d'un agent du groupe" },
    });
  });

  it("projet, ordinateur, limite de Claude et échec passent avant l'attente du groupe", () => {
    expect(groupCard([waiting()], { live: live({ linked: false }) }).line?.text).toMatch(
      /ordinateur à relier/,
    );
    expect(groupCard([waiting()], { live: live({ usagePaused: true }) }).line?.text).toMatch(
      /Limite d'utilisation/,
    );
    const failed: TaskFailure = { kind: "failed", reason: "max_turns", message: "x" };
    expect(groupCard([waiting({ failure: failed })]).line?.tone).toBe("alert");
    const busy: TaskFailure = { kind: "rejected", reason: "agent_busy", message: "x" };
    expect(groupCard([waiting({ failure: busy })]).line?.text).toBe("Démarre dans un instant");
  });

  it("retour de revue : la tâche attend l'agent qui l'a faite, puis le groupe s'il en est sorti", () => {
    const back = waiting({ agentId: "rose" });
    expect(groupCard([back, busyWith("rose")])).toMatchObject({
      assignee: "Rose · Développeurs",
      line: { text: "Démarre dès que Rose a fini" },
    });
    expect(
      groupCard([back, busyWith("rose"), busyWith("camille")], {
        groups: [{ ...devs, memberIds: ["camille"] }],
      }),
    ).toMatchObject({
      assignee: "Groupe Développeurs",
      line: { text: "En attente d'un agent du groupe" },
    });
  });

  it("en attente, elle se confie à quelqu'un d'autre ou se retire du groupe", () => {
    expect(groupCard([waiting()])).toMatchObject({
      actions: { assign: true, unassign: true },
      unassignLabel: "Retirer le groupe",
    });
    expect(groupCard([todo()])).toMatchObject({
      actions: { assign: false },
      unassignLabel: "Retirer l'agent",
    });
  });
});

describe("currentTasks : les tâches de la vue courante (#449)", () => {
  const MINUTE = 60_000;
  const DAY = 24 * 60 * MINUTE;
  const now = 10 * DAY;
  const done = (id: string, age: number) =>
    taskFixture({ id, status: "done", completedAt: now - age });

  it("garde une tâche terminée depuis 23 h 59, retire celle terminée depuis 24 h 01", () => {
    const tasks = [done("recente", DAY - MINUTE), done("ancienne", DAY + MINUTE)];
    expect(currentTasks(tasks, now).map((task) => task.id)).toEqual(["recente"]);
  });

  it("garde les autres statuts, même anciens", () => {
    const tasks = (["backlog", "todo", "in_progress", "review"] as const).map((status) =>
      taskFixture({ id: status, status, updatedAt: 0 }),
    );
    expect(currentTasks(tasks, now)).toBe(tasks);
  });

  it("la colonne « Terminé » vidée par l'archivage compte zéro tâche", () => {
    const columns = view(currentTasks([done("ancienne", 2 * DAY)], now)).columns;
    expect(columns.find((column) => column.status === "done")).toMatchObject({
      count: 0,
      label: "Terminé, aucune tâche",
      cards: [],
    });
  });
});

describe("resetDialog (#423)", () => {
  const task = { title: "Rapport", groupId: null, pausedAt: null };

  it("tâche en pause : annonce l'abandon de la session", () => {
    const dialog = resetDialog({ ...task, pausedAt: 1 }, "Camille");
    expect(dialog.keepLabel).toBe("Garder en pause");
    expect(dialog.body).toContain("La session en pause de Camille est abandonnée");
    expect(dialog.body).not.toContain("semble bloqué");
  });

  it("tâche en cours : la sortie de secours", () => {
    const dialog = resetDialog(task, "Camille");
    expect(dialog.keepLabel).toBe("Laisser en cours");
    expect(dialog.body).toContain("semble bloqué");
  });
});
