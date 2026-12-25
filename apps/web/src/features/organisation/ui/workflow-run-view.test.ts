import { describe, expect, it } from "vitest";
import { runHistoryFixture, workflowRunViewFixture } from "../../../testing/organisation-fixtures";
import {
  loopLabel,
  panelStepLine,
  resultRun,
  reviewLabels,
  runActions,
  runCardLine,
  runHistory,
} from "./workflow-run-view";

const agents = [
  { id: "agent-1", name: "Ada" },
  { id: "agent-2", name: "Basile" },
];

const live = workflowRunViewFixture({
  history: [runHistoryFixture()],
});

describe("résumé de la carte : l'étape en cours, son agent et le tour de correction n/N", () => {
  it("session en cours : étape, position, agent", () => {
    expect(runCardLine(live, agents)).toEqual({
      tone: "live",
      text: "Étape 1 sur 3 : Écrire · Ada",
    });
  });

  it("l'agent de l'étape courante est celui de l'étape, pas de la première", () => {
    const run = workflowRunViewFixture({
      currentStepId: "review",
      steps: workflowRunViewFixture().steps.map((step) =>
        step.id === "review" ? { ...step, agentId: "agent-2" } : step,
      ),
    });
    expect(runCardLine(run, agents)?.text).toBe("Étape 2 sur 3 : Relire · Basile");
  });

  it("tour de correction n/N dès le premier retour en arrière", () => {
    const run = workflowRunViewFixture({ currentStepId: "fix", loops: 1, maxLoops: 3 });
    expect(runCardLine(run, agents)?.text).toBe(
      "Étape 3 sur 3 : Corriger · Ada · Tour de correction 1/3",
    );
    expect(loopLabel(run)).toBe("Tour de correction 1/3");
    expect(loopLabel(workflowRunViewFixture())).toBeNull();
  });

  it("étape en attente de répartition : le dit, sans parler de session", () => {
    const run = workflowRunViewFixture({ awaitingDispatch: true });
    expect(runCardLine(run, agents)).toEqual({
      tone: "info",
      text: "Étape 1 sur 3 : Écrire · Ada · attend d'être lancée",
    });
  });

  it("étape en attente dans un bureau sans projet : « En attente : projet à choisir »", () => {
    const run = workflowRunViewFixture({ awaitingDispatch: true });
    expect(runCardLine(run, agents, { workingDirectory: "" })).toEqual({
      tone: "warning",
      text: "Étape 1 sur 3 : Écrire · Ada · En attente : projet à choisir",
    });
    expect(runCardLine(run, agents, { workingDirectory: "blog" })?.text).toBe(
      "Étape 1 sur 3 : Écrire · Ada · attend d'être lancée",
    );
  });

  it("en pause : motif et étape, ton d'alerte", () => {
    const run = workflowRunViewFixture({ status: "paused", pauseMessage: "Session interrompue." });
    expect(runCardLine(run, agents)).toEqual({
      tone: "alert",
      text: "En pause à l'étape 1 sur 3 : Écrire (Ada). Session interrompue.",
    });
    expect(runCardLine({ ...run, pauseMessage: null }, agents)?.text).toBe(
      "En pause à l'étape 1 sur 3 : Écrire (Ada).",
    );
  });

  describe("en pause sur une commande refusée par l'ordinateur (#466)", () => {
    const refused = (message: string) =>
      workflowRunViewFixture({
        status: "paused",
        pauseMessage: message,
        history: [
          runHistoryFixture({
            issue: "failed",
            finishedAt: 2,
            failure: message,
            invalidCommand: true,
          }),
        ],
      });

    it("dit qui refuse et pourquoi, sans le préfixe technique", () => {
      expect(
        runCardLine(refused("commande invalide : task.assign : prompt requis"), agents)?.text,
      ).toBe(
        "En pause à l'étape 1 sur 3 : Écrire (Ada). L'ordinateur a refusé cette tâche : prompt requis.",
      );
    });

    it("coupe un motif long", () => {
      const text = runCardLine(refused("mot ".repeat(2_000)), agents)?.text ?? "";
      expect(text).toContain("L'ordinateur a refusé cette tâche : mot");
      expect(text.endsWith("…")).toBe(true);
      expect(text.length).toBeLessThan(250);
    });

    it("une pause venue ensuite d'un autre motif garde son propre texte", () => {
      const run = { ...refused("prompt requis"), pauseMessage: "Le groupe est vide." };
      expect(runCardLine(run, agents)?.text).toBe(
        "En pause à l'étape 1 sur 3 : Écrire (Ada). Le groupe est vide.",
      );
    });
  });

  it("exécution terminée ou arrêtée : pas de ligne de suivi", () => {
    expect(runCardLine(workflowRunViewFixture({ status: "completed" }), agents)).toBeNull();
    expect(
      runCardLine(workflowRunViewFixture({ status: "stopped", stopReason: "user" }), agents),
    ).toBeNull();
  });

  it("agent retiré de l'entreprise : « un agent retiré », jamais d'identifiant", () => {
    expect(runCardLine(live, [])?.text).toBe("Étape 1 sur 3 : Écrire · un agent retiré");
  });
});

describe("panneau de l'agent (« En direct »)", () => {
  it("une ligne d'étape de workflow, avec le tour de correction", () => {
    expect(panelStepLine(live)).toBe("Workflow · étape 1 sur 3 : Écrire");
    const looping = workflowRunViewFixture({ currentStepId: "fix", loops: 2 });
    expect(panelStepLine(looping)).toBe(
      "Workflow · étape 3 sur 3 : Corriger · Tour de correction 2/3",
    );
  });

  it("en pause : le dit ; terminée : rien", () => {
    expect(panelStepLine(workflowRunViewFixture({ status: "paused" }))).toBe(
      "Workflow en pause · étape 1 sur 3 : Écrire",
    );
    expect(panelStepLine(workflowRunViewFixture({ status: "completed" }))).toBeNull();
  });
});

describe("historique des étapes", () => {
  const koRun = workflowRunViewFixture({
    currentStepId: "fix",
    awaitingDispatch: true,
    loops: 1,
    history: [
      runHistoryFixture({
        attemptId: "a1",
        issue: "ok",
        startedAt: new Date(2026, 0, 1, 10, 5).getTime(),
        finishedAt: 2,
        result: "Code v1",
      }),
      runHistoryFixture({
        stepId: "review",
        agentId: "agent-2",
        attemptId: "a2",
        issue: "ko",
        finishedAt: 3,
        result: "Compte rendu de relecture",
        verdict: {
          outcome: "ko",
          comment: "Il manque un test.\nEt un commentaire.",
          missing: false,
        },
      }),
    ],
  });

  it("chaque étape : titre, sorte, agent, heure et issue", () => {
    const [first] = runHistory(koRun, agents);
    expect(first).toMatchObject({
      position: 1,
      key: "a1",
      title: "Écrire",
      kind: "Travail",
      agent: "Ada",
      time: "10 h 05",
      outcome: "Terminé",
      tone: "ok",
      result: "Code v1",
      comment: null,
    });
  });

  it("le numéro d'une étape est sa place dans le workflow (les boucles reviennent sur le même numéro)", () => {
    const looped = workflowRunViewFixture({
      history: [
        runHistoryFixture({ attemptId: "a1", stepId: "write", issue: "ok" }),
        runHistoryFixture({ attemptId: "a2", stepId: "review", issue: "ko" }),
        runHistoryFixture({ attemptId: "a3", stepId: "fix", issue: "ok" }),
        runHistoryFixture({ attemptId: "a4", stepId: "review", issue: "ok" }),
      ],
    });
    expect(runHistory(looped, agents).map((item) => item.position)).toEqual([1, 2, 3, 2]);
  });

  it("un contrôle KO : les remarques du relecteur sont lisibles, en entier", () => {
    const items = runHistory(koRun, agents);
    expect(items[1]).toMatchObject({
      title: "Relire",
      kind: "Contrôle",
      agent: "Basile",
      outcome: "Ce n'est pas bon",
      tone: "ko",
      commentLabel: "Remarques du relecteur",
      comment: "Il manque un test.\nEt un commentaire.",
    });
  });

  it("un contrôle OK : « C'est bon » et l'avis du relecteur", () => {
    const run = workflowRunViewFixture({
      history: [
        runHistoryFixture({
          stepId: "review",
          issue: "ok",
          verdict: { outcome: "ok", comment: "Rien à redire.", missing: false },
        }),
      ],
    });
    expect(runHistory(run, agents)[0]).toMatchObject({
      outcome: "C'est bon",
      tone: "ok",
      commentLabel: "Avis du relecteur",
      comment: "Rien à redire.",
    });
  });

  it("verdict manquant : explique que le relecteur n'a pas conclu, sans afficher le texte technique", () => {
    const run = workflowRunViewFixture({
      history: [
        runHistoryFixture({
          stepId: "review",
          issue: "ko",
          verdict: { outcome: "ko", comment: "Verdict manquant : technique.", missing: true },
        }),
      ],
    });
    expect(runHistory(run, agents)[0]).toMatchObject({
      comment: null,
      missingNote:
        "Le relecteur n'a pas rendu de verdict : c'est traité comme « ce n'est pas bon ».",
    });
  });

  it("une étape en échec montre son message ; une étape en cours est « En cours »", () => {
    const run = workflowRunViewFixture({
      status: "paused",
      history: [
        runHistoryFixture({ issue: "failed", failure: "La session a été interrompue." }),
        runHistoryFixture({ attemptId: "a2" }),
      ],
    });
    const items = runHistory(run, agents);
    expect(items[0]).toMatchObject({
      outcome: "Échec",
      tone: "failed",
      failure: "La session a été interrompue.",
    });
    expect(items[1]).toMatchObject({ outcome: "En cours", tone: "running" });
  });

  it("l'étape en attente de répartition figure en dernier, « En attente de départ »", () => {
    const items = runHistory(koRun, agents);
    expect(items).toHaveLength(3);
    expect(items[2]).toMatchObject({
      key: "pending-fix",
      title: "Corriger",
      outcome: "En attente de départ",
      tone: "pending",
      agent: "Ada",
    });
  });

  it("un résultat tronqué est signalé", () => {
    const run = workflowRunViewFixture({
      history: [runHistoryFixture({ issue: "ok", result: "abc", resultTruncated: true })],
    });
    expect(runHistory(run, agents)[0]!.resultTruncated).toBe(true);
  });
});

describe("actions disponibles selon l'état (règles du serveur)", () => {
  it("session en cours : on ne peut pas arrêter (le serveur refuse), ni relancer", () => {
    expect(runActions(live)).toEqual({
      retry: false,
      stop: "disabled",
      stopHint: "Une étape est en cours : attendez sa fin pour arrêter le workflow.",
    });
  });

  it("étape en attente de départ : arrêter possible, relancer inutile", () => {
    expect(runActions(workflowRunViewFixture({ awaitingDispatch: true }))).toEqual({
      retry: false,
      stop: "enabled",
      stopHint: null,
    });
  });

  it("en pause : Relancer l'étape et Arrêter le workflow", () => {
    expect(runActions(workflowRunViewFixture({ status: "paused" }))).toEqual({
      retry: true,
      stop: "enabled",
      stopHint: null,
    });
  });

  it("arrêtée pour trop de corrections : aucune action de workflow (la décision se prend sur la tâche à valider)", () => {
    expect(
      runActions(workflowRunViewFixture({ status: "stopped", stopReason: "too_many_loops" })),
    ).toEqual({ retry: false, stop: "hidden", stopHint: null });
  });

  it("terminée ou arrêtée par vous : aucune action de workflow", () => {
    for (const run of [
      workflowRunViewFixture({ status: "completed" }),
      workflowRunViewFixture({ status: "stopped", stopReason: "user" }),
    ]) {
      expect(runActions(run)).toEqual({
        retry: false,
        stop: "hidden",
        stopHint: null,
      });
    }
  });
});

describe("l'exécution n'explique plus la tâche (redemandée puis refaite sans workflow)", () => {
  const stale = workflowRunViewFixture({
    status: "stopped",
    stopReason: "too_many_loops",
    stopMessage: "Trop de corrections : à vous de décider",
    current: false,
  });

  it("« Valider quand même » et la note ne s'appliquent pas à une exécution périmée", () => {
    expect(reviewLabels(stale)).toEqual({
      approveLabel: "Valider",
      reworkLabel: "Redemander",
      note: null,
    });
  });

  it("resultRun : l'exécution n'est montrée avec le résultat que si c'est elle qui l'a produit", () => {
    expect(resultRun(stale)).toBeNull();
    expect(resultRun(undefined)).toBeNull();
    const fresh = workflowRunViewFixture({ status: "stopped", stopReason: "user" });
    expect(resultRun(fresh)).toBe(fresh);
  });
});

describe("libellés de la validation d'une tâche sortie d'un workflow", () => {
  it("sans exécution ou hors « trop de corrections » : Valider / Redemander", () => {
    const plain = { approveLabel: "Valider", reworkLabel: "Redemander", note: null };
    expect(reviewLabels(null)).toEqual(plain);
    expect(reviewLabels(workflowRunViewFixture({ status: "completed" }))).toEqual(plain);
    expect(reviewLabels(workflowRunViewFixture({ status: "stopped", stopReason: "user" }))).toEqual(
      plain,
    );
  });

  it("trop de corrections : « Valider quand même » et le motif", () => {
    expect(
      reviewLabels(
        workflowRunViewFixture({
          status: "stopped",
          stopReason: "too_many_loops",
          stopMessage: "Trop de corrections : à vous de décider",
        }),
      ),
    ).toEqual({
      approveLabel: "Valider quand même",
      reworkLabel: "Redemander",
      note: "Trop de corrections : à vous de décider",
    });
  });
});
