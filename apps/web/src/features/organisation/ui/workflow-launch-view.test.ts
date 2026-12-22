import { describe, expect, it } from "vitest";
import { agentFixture, taskFixture, workflowFixture } from "../../../testing/organisation-fixtures";
import { DEFAULT_WORKFLOWS } from "../domain/default-workflows";
import {
  LAUNCH_EMPTY_TASKS,
  launchChoices,
  launchRecap,
  launchableTasks,
  workflowFailureMessage,
} from "./workflow-launch-view";

const ada = agentFixture({ id: "agent-1", name: "Ada" });
const basile = agentFixture({ id: "agent-2", name: "Basile" });
const ceo = agentFixture({ id: "ceo", name: "Cléo", kind: "ceo" });

describe("workflows lançables", () => {
  const mine = workflowFixture({ id: "mine", name: "Le mien" });
  const broken = workflowFixture({
    id: "broken",
    name: "Cassé",
    steps: workflowFixture().steps.map((step) => ({ ...step, agentId: "renvoye" })),
  });
  const builtin = DEFAULT_WORKFLOWS[0]!;

  it("un workflow de l'entreprise dont tous les agents existent est lançable", () => {
    expect(launchChoices([mine], [ada])[0]).toMatchObject({
      id: "mine",
      name: "Le mien",
      launchable: true,
      reason: null,
      summary: "3 étapes dont 1 contrôle",
    });
  });

  it("un workflow par défaut est désactivé : « Dupliquez-le pour choisir ses agents »", () => {
    expect(launchChoices([builtin], [ada])[0]).toMatchObject({
      launchable: false,
      reason: "Dupliquez-le pour choisir ses agents",
    });
  });

  it("un workflow à réparer (agent renvoyé ou non choisi) est désactivé : « À réparer »", () => {
    expect(launchChoices([broken], [ada])[0]).toMatchObject({
      launchable: false,
      reason: "À réparer",
    });
    const unchosen = workflowFixture({
      steps: workflowFixture().steps.map((step) => ({ ...step, agentId: null })),
    });
    expect(launchChoices([unchosen], [ada])[0]).toMatchObject({ reason: "À réparer" });
  });

  it("le CEO ne tient pas une étape : un workflow qui le désigne est « À réparer »", () => {
    const withCeo = workflowFixture({
      steps: workflowFixture().steps.map((step) => ({ ...step, agentId: "ceo" })),
    });
    expect(launchChoices([withCeo], [ada, ceo])[0]).toMatchObject({ reason: "À réparer" });
  });

  it("un agent sans bureau : motif explicite, le moteur refuserait le lancement", () => {
    const homeless = agentFixture({ id: "agent-1", name: "Ada", officeId: null });
    expect(launchChoices([mine], [homeless])[0]).toMatchObject({
      launchable: false,
      reason: "Agent sans bureau : placez-le dans un bureau pour lancer ce workflow.",
    });
  });

  it("les lançables passent d'abord, l'ordre reçu est gardé ensuite", () => {
    const ids = launchChoices([builtin, broken, mine], [ada]).map((choice) => choice.id);
    expect(ids).toEqual(["mine", builtin.id, "broken"]);
  });
});

describe("récapitulatif de lancement : numéros de l'éditeur", () => {
  it("le départ n'est pas la première étape du tableau : les numéros restent ceux du tableau", () => {
    const base = workflowFixture();
    const recap = launchRecap(
      workflowFixture({
        startStepId: "write",
        steps: [base.steps[2]!, base.steps[1]!, base.steps[0]!],
      }),
      [ada],
    );
    expect(recap.steps.map((step) => [step.position, step.title])).toEqual([
      [1, "Corriger"],
      [2, "Relire"],
      [3, "Écrire"],
    ]);
  });
});

describe("récapitulatif de lancement", () => {
  it("chaque étape dans l'ordre du workflow, avec sa sorte et son agent", () => {
    const workflow = workflowFixture({
      maxLoops: 2,
      steps: workflowFixture().steps.map((step) =>
        step.id === "review" ? { ...step, agentId: "agent-2" } : step,
      ),
    });
    expect(launchRecap(workflow, [ada, basile])).toEqual({
      name: "Mon workflow",
      steps: [
        { position: 1, title: "Écrire", kind: "Travail", agent: "Ada" },
        { position: 2, title: "Relire", kind: "Contrôle", agent: "Basile" },
        { position: 3, title: "Corriger", kind: "Travail", agent: "Ada" },
      ],
      loops: "Jusqu'à 2 tours de correction avant de vous redonner la main.",
    });
  });

  it("un seul tour : singulier ; un agent retiré : « un agent retiré »", () => {
    const recap = launchRecap(workflowFixture({ maxLoops: 1 }), []);
    expect(recap.loops).toBe("Jusqu'à 1 tour de correction avant de vous redonner la main.");
    expect(recap.steps[0]!.agent).toBe("un agent retiré");
  });
});

describe("tâches à confier à un workflow (depuis la boutique)", () => {
  const backlog = taskFixture({
    id: "b",
    title: "Idée",
    status: "backlog",
    agentId: null,
    createdAt: 2,
  });
  const todo = taskFixture({ id: "t", title: "À faire", status: "todo", createdAt: 1 });
  const running = taskFixture({ id: "r", status: "in_progress" });
  const review = taskFixture({ id: "v", status: "review" });
  const elsewhere = taskFixture({
    id: "e",
    status: "todo",
    failure: { kind: "running_elsewhere", message: "x", since: 1 },
  });

  it("Backlog et À faire seulement, la plus ancienne d'abord, avec la colonne", () => {
    expect(launchableTasks([backlog, todo, running, review, elsewhere])).toEqual([
      { id: "t", title: "À faire", column: "À faire" },
      { id: "b", title: "Idée", column: "Boîte à idées" },
    ]);
  });

  it("message quand il n'y en a aucune", () => {
    expect(launchableTasks([running])).toEqual([]);
    expect(LAUNCH_EMPTY_TASKS).toContain("boîte à idées");
  });
});

describe("erreurs de lancement du serveur", () => {
  const steps = workflowFixture().steps;
  const rejected = (code: string, message: string, field?: string) => ({
    kind: "rejected" as const,
    code,
    message,
    ...(field ? { field } : {}),
  });

  it("workflow_not_launchable : explique qu'il faut le dupliquer", () => {
    expect(workflowFailureMessage(rejected("workflow_not_launchable", "x"))).toBe(
      "Ce workflow ne se lance pas tel quel : dupliquez-le pour choisir les agents de ses étapes.",
    );
  });

  it("workflow_run_active : la tâche a déjà un workflow en cours", () => {
    expect(workflowFailureMessage(rejected("workflow_run_active", "x"))).toBe(
      "Cette tâche a déjà un workflow en cours. Suivez-le depuis sa carte, ou arrêtez-le.",
    );
  });

  it("steps.N.agentId : l'étape est nommée (sans doublon quand le serveur la nomme déjà)", () => {
    expect(
      workflowFailureMessage(
        rejected("invalid", "Cet agent n'a pas de bureau.", "steps.1.agentId"),
        steps,
      ),
    ).toBe("Étape 2 « Relire » : Cet agent n'a pas de bureau.");
    expect(
      workflowFailureMessage(
        rejected("invalid", "Choisissez un agent pour l'étape « Relire ».", "steps.1.agentId"),
        steps,
      ),
    ).toBe("Choisissez un agent pour l'étape « Relire ».");
    expect(
      workflowFailureMessage(rejected("invalid", "Agent absent.", "steps.9.agentId"), steps),
    ).toBe("Agent absent.");
  });

  it("workflow ou tâche disparus, refus de transition : message clair", () => {
    expect(workflowFailureMessage(rejected("unknown_reference", "x", "workflowId"))).toBe(
      "Ce workflow n'existe plus : rechargez la liste.",
    );
    expect(workflowFailureMessage(rejected("not_found", "x"))).toBe(
      "Cette tâche n'existe plus ou n'a pas de workflow.",
    );
    expect(workflowFailureMessage(rejected("invalid_transition", "Une session tourne."))).toBe(
      "Une session tourne.",
    );
  });

  it("session expirée et panne : les phrases de la fenêtre Workflows", () => {
    expect(workflowFailureMessage({ kind: "unauthenticated" })).toBe(
      "Votre session a expiré : reconnectez-vous.",
    );
    expect(workflowFailureMessage({ kind: "unavailable" })).toBe(
      "Le service ne répond pas. Réessayez dans un instant.",
    );
  });
});
