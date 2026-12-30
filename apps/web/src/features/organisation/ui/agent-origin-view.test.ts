import { describe, expect, it } from "vitest";
import {
  agentFixture,
  taskFixture,
  workflowFixture,
  workflowRunViewFixture,
} from "../../../testing/organisation-fixtures";
import { toTaskView } from "../../../testing/to-task-view";
import {
  createdByLabel,
  createdTasksFrom,
  createdTasksView,
  indexCreatedTasks,
  runStartedByLabel,
  taskOriginView,
  workflowOriginView,
} from "./agent-origin-view";

const by = (sourceTaskId: string, agentId = "ada") => ({
  agentId,
  sourceTaskId,
  depth: 1,
  requestId: `req-${sourceTaskId}-${agentId}`,
});

const ada = agentFixture({ id: "ada", name: "Ada" });
const source = toTaskView(
  taskFixture({ id: "src", title: "Préparer la sortie", status: "in_progress" }),
);
const child = toTaskView(
  taskFixture({ id: "child", title: "Relire", status: "todo", createdByAgent: by("src") }),
);
const manual = toTaskView(taskFixture({ id: "manual" }));

describe("createdByLabel : badge « Créée par <agent> » de la carte", () => {
  it("nomme l'agent", () => {
    expect(createdByLabel(child, [ada])).toBe("Créée par Ada");
  });
  it("agent introuvable : libellé neutre", () => {
    expect(createdByLabel(child, [])).toBe("Créée par un agent");
  });
  it("une tâche saisie à la main n'a pas de badge", () => {
    expect(createdByLabel(manual, [ada])).toBeNull();
  });
});

describe("taskOriginView : « Créée par <agent> depuis « <tâche source> » »", () => {
  it("cite la tâche source et permet de l'ouvrir", () => {
    expect(taskOriginView(child, [source, child], [ada])).toEqual({
      text: "Créée par Ada depuis « Préparer la sortie »",
      source: { id: "src", status: "in_progress" },
    });
  });
  it("source absente du tableau (supprimée ou archivée) : libellé neutre, sans lien", () => {
    expect(taskOriginView(child, [child], [ada])).toEqual({
      text: "Créée par Ada depuis une tâche qui n'est plus au tableau",
      source: null,
    });
  });
  it("agent introuvable : libellé neutre", () => {
    expect(taskOriginView(child, [source, child], [])?.text).toBe(
      "Créée par un agent depuis « Préparer la sortie »",
    );
  });
  it("rien pour une tâche non créée par un agent", () => {
    expect(taskOriginView(manual, [manual], [ada])).toBeNull();
  });
});

describe("createdTasksView : « Tâches créées » d'une tâche source", () => {
  it("liste les tâches chargées créées depuis elle, de la plus ancienne à la plus récente", () => {
    const second = toTaskView(
      taskFixture({
        id: "b",
        title: "Tester",
        status: "backlog",
        createdAt: 5,
        createdByAgent: by("src", "bob"),
      }),
    );
    const first = toTaskView(
      taskFixture({
        id: "a",
        title: "Écrire",
        status: "review",
        createdAt: 3,
        createdByAgent: by("src"),
      }),
    );
    const other = toTaskView(
      taskFixture({ id: "o", title: "Autre", createdByAgent: by("elsewhere") }),
    );
    expect(createdTasksView(source, [source, second, other, first])).toEqual([
      { id: "a", title: "Écrire", statusLabel: "À valider" },
      { id: "b", title: "Tester", statusLabel: "Boîte à idées" },
    ]);
  });
  it("vide quand rien n'a été créé", () => {
    expect(createdTasksView(source, [source, manual])).toEqual([]);
  });
});

describe("indexCreatedTasks : index par tâche source (une seule passe)", () => {
  const mk = (id: string, src: string, createdAt: number) =>
    toTaskView(taskFixture({ id, title: id, createdAt, createdByAgent: by(src) }));
  const all = [source, mk("b", "src", 5), mk("a", "src", 3), mk("z", "other", 1), manual];

  it("donne la même liste que createdTasksView pour chaque tâche", () => {
    const index = indexCreatedTasks(all);
    for (const task of all) {
      expect(createdTasksFrom(index, task)).toEqual(createdTasksView(task, all));
    }
  });

  it("ne garde que les tâches créées par un agent, groupées par source", () => {
    const index = indexCreatedTasks(all);
    expect([...index.keys()].sort()).toEqual(["other", "src"]);
    expect(createdTasksFrom(index, manual)).toEqual([]);
  });
});

describe("workflowOriginView : « Créé par <agent> » et « depuis « <tâche source> » » (#213)", () => {
  const byAda = workflowFixture({
    createdByAgent: { agentId: "ada", sourceTaskId: "src", requestId: "req-w" },
  });
  it("nomme l'agent et la tâche source chargée", () => {
    expect(workflowOriginView(byAda, [source], [ada])).toEqual({
      badge: "Créé par Ada",
      detail: "depuis « Préparer la sortie »",
    });
  });
  it("source absente du tableau : libellé neutre", () => {
    expect(workflowOriginView(byAda, [], [ada])).toEqual({
      badge: "Créé par Ada",
      detail: "depuis une tâche qui n'est plus au tableau",
    });
  });
  it("agent introuvable : libellé neutre", () => {
    expect(workflowOriginView(byAda, [source], [])?.badge).toBe("Créé par un agent");
  });
  it("rien pour un workflow créé par l'utilisateur", () => {
    expect(workflowOriginView(workflowFixture(), [source], [ada])).toBeNull();
  });
});

describe("runStartedByLabel : « Workflow lancé par <agent> » (#213)", () => {
  const started = workflowRunViewFixture({
    startedByAgent: { agentId: "ada", sourceTaskId: "src", requestId: "r" },
  });
  it("nomme l'agent", () => {
    expect(runStartedByLabel(started, [ada])).toBe("Workflow lancé par Ada");
  });
  it("agent introuvable : libellé neutre", () => {
    expect(runStartedByLabel(started, [])).toBe("Workflow lancé par un agent");
  });
  it("lancé par l'utilisateur, ou exécution inconnue : rien", () => {
    expect(runStartedByLabel(workflowRunViewFixture(), [ada])).toBeNull();
    expect(runStartedByLabel(undefined, [ada])).toBeNull();
  });
});
