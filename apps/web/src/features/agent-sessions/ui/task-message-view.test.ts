import { describe, expect, it } from "vitest";
import { journalLine } from "./agent-live-view";
import { applyToAttempts } from "../domain/task-attempts";
import {
  isDelivered,
  messageTask,
  taskMessageView,
  type TaskMessageViewInput,
} from "./task-message-view";

const base: TaskMessageViewInput = {
  name: "Camille",
  availability: "available",
  running: true,
  attemptKnown: true,
  draftFor: null,
  draft: "Utilise le bleu",
  attempt: null,
  entry: undefined,
};
const view = (over: Partial<TaskMessageViewInput> = {}) => taskMessageView({ ...base, ...over });
const attempt = { messageId: "m1", sent: true };

describe("taskMessageView", () => {
  it("tâche en cours : champ libellé au nom de l'agent, envoi possible", () => {
    expect(view()).toMatchObject({
      visible: true,
      label: "Écrire à Camille",
      sendLabel: "Envoyer",
      canSend: true,
      disabled: false,
      readOnly: false,
      error: null,
    });
    expect(view().help).toContain("Camille le lira à son prochain pas");
    expect(view().help).toContain("500 caractères maximum");
  });

  it("sans tâche ni texte, le champ n'est pas montré", () => {
    expect(view({ running: false, draft: "" }).visible).toBe(false);
  });

  it("champ vide : rien à envoyer", () => {
    expect(view({ draft: "  " }).canSend).toBe(false);
  });

  it("trop long : compteur et envoi bloqué", () => {
    const shown = view({ draft: "a".repeat(534) });
    expect(shown.canSend).toBe(false);
    expect(shown.tooLong).toBe(
      "Message trop long : 534 / 500 caractères. Raccourcissez-le de 34 caractères.",
    );
  });

  it("envoi en cours : bouton en attente, champ figé", () => {
    expect(view({ attempt, entry: { delivery: "sending" } })).toMatchObject({
      sendLabel: "Envoi…",
      canSend: false,
      readOnly: true,
    });
  });

  it("la tâche se termine pendant la saisie : texte conservé, raison écrite, copie proposée", () => {
    expect(view({ running: false })).toMatchObject({
      visible: true,
      canSend: false,
      readOnly: true,
      canCopy: true,
      notice: "La tâche est terminée : on ne peut plus écrire à Camille. Créez une nouvelle tâche.",
    });
  });

  it.each([
    ["task_finished", "Camille a terminé sa tâche"],
    ["attempt_mismatch", "la tâche a été relancée entre-temps"],
    ["too_many_pending", "Camille n'a pas encore lu vos derniers messages"],
  ] as const)("refus %s : cause écrite, texte conservé", (rejection, cause) => {
    expect(view({ attempt, entry: { delivery: "rejected", rejection } })).toMatchObject({
      error: `Le message n'a pas été envoyé : ${cause}. Votre texte est conservé.`,
      canCopy: true,
    });
  });

  it("liaison coupée avant la réponse : le dit et permet de réessayer", () => {
    const shown = view({ attempt, entry: { delivery: "unconfirmed" } });
    expect(shown.error).toContain("n'a peut-être pas été envoyé");
    expect(shown.canSend).toBe(true);
  });

  it("ordinateur non relié au moment de l'envoi", () => {
    expect(view({ attempt: { messageId: "m1", sent: false } }).error).toBe(
      "Le message n'a pas été envoyé : l'ordinateur n'est pas relié. Votre texte est conservé.",
    );
  });

  it("assistant trop ancien : champ désactivé avec explication", () => {
    const shown = view({ availability: "outdated" });
    expect(shown).toMatchObject({ disabled: true, canSend: false });
    expect(shown.notice).toContain("Mettez à jour l'assistant");
  });

  it("ordinateur hors ligne : envoi impossible, avec la marche à suivre", () => {
    const shown = view({ availability: "offline" });
    expect(shown.canSend).toBe(false);
    expect(shown.notice).toContain("Ouvrez Open Space sur votre ordinateur");
  });

  it("liaison coupée : la tâche tourne toujours, le champ ne la dit pas terminée", () => {
    const current = { taskId: "t1", title: "A" };
    const started = applyToAttempts({}, {
      type: "task_started",
      agentId: "a1",
      taskId: "t1",
      attemptId: "at1",
    } as never);
    const task = messageTask(current, applyToAttempts(started, { type: "unlinked" } as never));
    expect(task).toEqual(current);
    const shown = view({
      availability: "offline",
      running: task !== null,
      attemptKnown: task?.attemptId !== undefined,
      draft: "",
    });
    expect(shown.visible).toBe(true);
    expect(shown.canSend).toBe(false);
    expect(shown.notice).toContain("L'ordinateur n'est pas relié");
  });

  it("tentative pas encore annoncée : patienter, sans envoi", () => {
    const shown = view({ attemptKnown: false });
    expect(shown.canSend).toBe(false);
    expect(shown.notice).toContain("patientez");
  });

  it("texte écrit pour une autre tâche : envoi bloqué, effaçable et copiable", () => {
    expect(view({ draftFor: "Rédiger le rapport" })).toMatchObject({
      canSend: false,
      readOnly: false,
      canCopy: true,
      notice:
        "Ce message était pour « Rédiger le rapport ». Copiez-le ou effacez le champ avant d'écrire à Camille.",
    });
  });

  it("annonce l'envoi puis la réception", () => {
    expect(view({ entry: { delivery: "sent" } }).announcement).toBe("Message envoyé à Camille.");
    expect(view({ entry: { delivery: "read" } }).announcement).toBe(
      "Camille a reçu votre message.",
    );
  });

  it("le champ n'est vidé qu'après succès", () => {
    expect(isDelivered("sent")).toBe(true);
    expect(isDelivered("read")).toBe(true);
    for (const delivery of ["sending", "rejected", "unconfirmed", undefined] as const)
      expect(isDelivered(delivery)).toBe(false);
  });
});

describe("journalLine : message de l'utilisateur", () => {
  it.each([
    ["sending", "Envoi…"],
    ["sent", "Envoyé"],
    ["read", "✓ Reçu"],
    ["rejected", "Non envoyé"],
    ["unconfirmed", "Non confirmé"],
  ] as const)("%s : %s", (delivery, outcomeLabel) => {
    expect(
      journalLine({ id: 1, at: 0, kind: "user_message", text: "Bleu", delivery }),
    ).toMatchObject({ title: "Vous", detail: "Bleu", outcomeLabel });
  });
});
