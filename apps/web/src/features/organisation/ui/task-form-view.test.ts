import { describe, expect, it } from "vitest";
import { officeFixture } from "../../../testing/organisation-fixtures";
import {
  WHEN_CHOICES,
  scheduleKindFor,
  scheduledMessage,
  whenActions,
  TASK_DESCRIPTION_MAX,
  TASK_TITLE_MAX,
  checkTaskForm,
  defaultOfficeId,
  feedbackCount,
  officeProjectNotice,
  reviewDecision,
  taskResultView,
} from "./task-form-view";
import { agentFixture, taskFixture } from "../../../testing/organisation-fixtures";

const a = officeFixture({ id: "a", name: "Studio Web" });
const b = officeFixture({ id: "b", name: "Data", slot: { x: 1, y: 0 } });

describe("checkTaskForm : validation alignée sur le domaine", () => {
  it("accepte un titre et une description valides (titre rogné)", () => {
    expect(
      checkTaskForm({ title: " Tarifs ", description: "Trois colonnes", officeId: "a" }),
    ).toEqual({
      ok: true,
      value: { title: "Tarifs", description: "Trois colonnes", officeId: "a" },
    });
  });

  it("refuse un titre vide avec le message du domaine", () => {
    const result = checkTaskForm({ title: " ", description: "", officeId: "a" });
    expect(result).toEqual({
      ok: false,
      error: { title: "Le titre doit contenir de 1 à 200 caractères." },
    });
  });

  it("refuse un titre trop long et une description trop longue", () => {
    const result = checkTaskForm({
      title: "x".repeat(TASK_TITLE_MAX + 1),
      description: "y".repeat(TASK_DESCRIPTION_MAX + 1),
      officeId: "a",
    });
    expect(result.ok).toBe(false);
    expect(!result.ok && Object.keys(result.error)).toEqual(["title", "description"]);
  });

  it("refuse l'absence de bureau", () => {
    expect(checkTaskForm({ title: "T", description: "", officeId: "" })).toEqual({
      ok: false,
      error: { officeId: "Choisissez un bureau." },
    });
  });

  it("expose les bornes du domaine", () => {
    expect([TASK_TITLE_MAX, TASK_DESCRIPTION_MAX]).toEqual([200, 20_000]);
  });
});

describe("defaultOfficeId : bureau proposé à la création", () => {
  it("le filtre du tableau d'abord, puis le bureau ciblé, puis le premier", () => {
    expect(defaultOfficeId([a, b], "b", "a")).toBe("b");
    expect(defaultOfficeId([a, b], null, "b")).toBe("b");
    expect(defaultOfficeId([a, b], null, null)).toBe("a");
    expect(defaultOfficeId([a, b], "zzz", "yyy")).toBe("a");
    expect(defaultOfficeId([], null, null)).toBe("");
  });
});

describe("defaultOfficeId : le bureau du CEO n'est pas proposé par défaut", () => {
  const ceo = officeFixture({ id: "ceo", kind: "ceo", slot: { x: 0, y: 1 } });

  it("sans filtre ni bureau ciblé : le premier bureau standard, même si le CEO est en tête", () => {
    expect(defaultOfficeId([ceo, a, b], null, null)).toBe("a");
    expect(defaultOfficeId([ceo, a, b], "zzz", "yyy")).toBe("a");
  });

  it("le bureau du CEO reste sélectionnable : filtre ou bureau ciblé", () => {
    expect(defaultOfficeId([ceo, a], "ceo", null)).toBe("ceo");
    expect(defaultOfficeId([ceo, a], null, "ceo")).toBe("ceo");
  });

  it("sans bureau standard : repli sur le premier bureau", () => {
    expect(defaultOfficeId([ceo], null, null)).toBe("ceo");
  });
});

describe("taskResultView : fenêtre « Voir le résultat »", () => {
  const rose = agentFixture({ id: "rose", name: "Rose", officeId: "a" });
  const at = new Date(2026, 0, 5, 11, 5).getTime();
  const review = taskFixture({
    id: "t",
    title: "Relire les mentions légales",
    status: "review",
    agentId: "rose",
    officeId: "a",
    result: "J'ai relu la page.\n- fichier modifié",
    updatedAt: at,
    usage: {
      inputTokens: 1,
      outputTokens: 1,
      cacheReadInputTokens: 0,
      cacheCreationInputTokens: 0,
      costUsd: 0,
      durationMs: 12 * 60_000,
      numTurns: 3,
    },
  });

  it("agent, heure de fin, durée et libellés", () => {
    expect(taskResultView(review, rose)).toMatchObject({
      title: "Relire les mentions légales",
      byline: "Rose a terminé à 11 h 05 · 12 min de travail",
      resultHeading: "Ce que Rose a fait",
      commentLabel: "Un commentaire pour Rose (si vous redemandez)",
      truncatedNote: null,
    });
  });

  it("le résultat reste du texte brut, tel quel (jamais interprété)", () => {
    const hostile = { ...review, result: "<img src=x onerror=alert(1)> **gras**" };
    expect(taskResultView(hostile, rose).text).toBe("<img src=x onerror=alert(1)> **gras**");
  });

  it("signale un résultat tronqué", () => {
    expect(taskResultView({ ...review, resultTruncated: true }, rose).truncatedNote).toBe(
      "Le résultat était trop long : la fin a été coupée.",
    );
  });

  it("sans résultat ni durée ni agent : formulations neutres", () => {
    const bare = { ...review, result: null, usage: null };
    expect(taskResultView(bare, null)).toMatchObject({
      byline: "Terminé à 11 h 05",
      text: "L'agent n'a pas laissé de compte rendu.",
      resultHeading: "Ce que l'agent a fait",
      commentLabel: "Un commentaire pour l'agent (si vous redemandez)",
    });
  });

  it("durée : moins d'une minute, minutes, heures", () => {
    const withDuration = (durationMs: number) =>
      taskResultView({ ...review, usage: { ...review.usage!, durationMs } }, rose).byline;
    expect(withDuration(20_000)).toBe("Rose a terminé à 11 h 05 · moins d'une minute de travail");
    expect(withDuration(65 * 60_000)).toBe("Rose a terminé à 11 h 05 · 1 h 05 de travail");
  });

  it("compteur du commentaire (limite du domaine)", () => {
    expect(feedbackCount("abc")).toEqual({ text: "3 / 2000", over: false });
    expect(feedbackCount("x".repeat(2001)).over).toBe(true);
  });
});

describe("reviewDecision : « Valider » ne perd pas un commentaire en silence", () => {
  it("sans commentaire (ou espaces) : on peut valider, pas d'avertissement", () => {
    expect(reviewDecision("")).toMatchObject({ approveDisabled: false, approveHint: null });
    expect(reviewDecision("  \n ")).toMatchObject({ approveDisabled: false, approveHint: null });
  });

  it("avec un commentaire : Valider est désactivé et on explique pourquoi", () => {
    const decision = reviewDecision("Ajoute le SIRET");
    expect(decision.approveDisabled).toBe(true);
    expect(decision.approveHint).toBe(
      "Votre commentaire ne sera pas envoyé si vous validez : utilisez « Redemander », ou effacez-le pour valider.",
    );
  });

  it("reprend le compteur du commentaire", () => {
    expect(reviewDecision("abc").count).toEqual({ text: "3 / 2000", over: false });
  });
});

describe("officeProjectNotice : bureau sans projet (#138)", () => {
  it("prévient que la tâche attendra le choix d'un projet", () => {
    expect(officeProjectNotice(officeFixture({ workingDirectory: "" }))).toBe(
      "Ce bureau n'a pas encore de projet : ses tâches attendront qu'il soit choisi.",
    );
  });
  it("rien à signaler quand le bureau a un projet", () => {
    expect(officeProjectNotice(officeFixture({ workingDirectory: "blog" }))).toBeNull();
  });
  it("rien pour le bureau du CEO (sans projet, mais la tâche passe par le CEO)", () => {
    expect(officeProjectNotice(officeFixture({ kind: "ceo", workingDirectory: "" }))).toBeNull();
  });
  it("rien sans bureau choisi", () => {
    expect(officeProjectNotice(undefined)).toBeNull();
  });
});

describe("« Quand ? » : dès que possible, à une date ou régulièrement", () => {
  it("propose les trois choix dans l'ordre de la maquette", () => {
    expect(WHEN_CHOICES.map((choice) => [choice.value, choice.label])).toEqual([
      ["asap", "Dès que possible"],
      ["date", "À une date"],
      ["recurring", "↻ Régulièrement"],
    ]);
  });

  it("« Dès que possible » garde le comportement actuel : Backlog ou agent", () => {
    expect(whenActions("asap")).toEqual({ backlog: true, scheduled: false });
  });

  it("une tâche programmée ne va pas au Backlog : elle naît à l'heure prévue", () => {
    expect(whenActions("date")).toEqual({ backlog: false, scheduled: true });
    expect(whenActions("recurring")).toEqual({ backlog: false, scheduled: true });
  });

  it("« À une date » est une exécution unique ; « Régulièrement » un planning répété", () => {
    expect(scheduleKindFor("date", "weekly")).toBe("once");
    expect(scheduleKindFor("recurring", "once")).toBe("weekly");
    expect(scheduleKindFor("recurring", "monthly")).toBe("monthly");
    expect(scheduleKindFor("asap", "daily")).toBe("daily");
  });

  it("dit que la tâche est programmée, avec le résumé du planning", () => {
    expect(scheduledMessage("Rapport", "Chaque lundi à 8:00")).toBe(
      "« Rapport » est programmée : chaque lundi à 8:00.",
    );
    expect(scheduledMessage("Bilan", "Le 14 décembre 2026 à 9:30")).toBe(
      "« Bilan » est programmée : le 14 décembre 2026 à 9:30.",
    );
  });
});
