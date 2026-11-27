import { describe, expect, it } from "vitest";
import type { PermissionRequest } from "@/features/agent-sessions/domain/session-events";
import {
  advanceFromGone,
  answerFor,
  focusAfterAnswer,
  focusReturn,
  notificationTarget,
  pruneLater,
  shortDetail,
  statusMessage,
  stepFocus,
  syncFocus,
  SEND_FAILED_MESSAGE,
} from "./permission-queue";

const req = (requestId: string): PermissionRequest => ({
  requestId,
  agentId: "a",
  taskId: "t",
  toolUseId: "u",
  tool: "Bash",
  title: requestId,
  input: {},
  truncated: false,
  expiresAt: 10,
});
const [A, B, C] = [req("A"), req("B"), req("C")];

describe("notificationTarget", () => {
  it("vise la demande la plus ancienne", () => {
    expect(notificationTarget([A, B], new Set())).toBe(A);
  });
  it("« Plus tard » masque jusqu'à une nouvelle demande, qui devient la cible", () => {
    const later = new Set(["A", "B"]);
    expect(notificationTarget([A, B], later)).toBeNull();
    expect(notificationTarget([A, B, C], later)).toBe(C);
  });
  it("rien en attente : rien", () => {
    expect(notificationTarget([], new Set())).toBeNull();
  });
});

describe("syncFocus", () => {
  it("B : une autre demande expire, la demande lue reste affichée et son rang suit", () => {
    expect(syncFocus([B, C], { id: "B", index: 1 })).toEqual({ id: "B", index: 0, gone: false });
  });
  it("A : la demande lue expire, elle n'est pas remplacée d'office : état « disparue »", () => {
    expect(syncFocus([B, C], { id: "A", index: 0 })).toEqual({ id: "A", index: 0, gone: true });
  });
  it("la disparue reste disparue, avec un rang borné à la file", () => {
    expect(syncFocus([A], { id: "C", index: 2, gone: true })).toEqual({
      id: "C",
      index: 0,
      gone: true,
    });
  });
  it("D : plus rien en attente : null", () => {
    expect(syncFocus([], { id: "A", index: 0 })).toBeNull();
  });
});

describe("advanceFromGone", () => {
  it("« Demande suivante » : celle qui a pris la place de la disparue", () => {
    expect(advanceFromGone([B, C], { id: "A", index: 0, gone: true })).toEqual({
      id: "B",
      index: 0,
    });
  });
  it("disparue en fin de file : recule sur la dernière ; file vide : null", () => {
    expect(advanceFromGone([A, B], { id: "C", index: 2, gone: true })).toEqual({
      id: "B",
      index: 1,
    });
    expect(advanceFromGone([], { id: "C", index: 0, gone: true })).toBeNull();
  });
});

describe("focusAfterAnswer", () => {
  it("C : après une réponse, la suivante est affichée, et son id est suivi", () => {
    expect(focusAfterAnswer([A, B, C], "A", 0)).toEqual({ id: "B", index: 0 });
  });
  it("réponse à la dernière : recule sur la précédente", () => {
    expect(focusAfterAnswer([A, B, C], "C", 2)).toEqual({ id: "B", index: 1 });
  });
  it("D : réponse à la seule demande : fenêtre fermée (null)", () => {
    expect(focusAfterAnswer([A], "A", 0)).toBeNull();
  });
});

describe("pruneLater", () => {
  it("ne garde que les ids encore dans la file", () => {
    expect(pruneLater(new Set(["A", "Z"]), [A, B])).toEqual(new Set(["A"]));
  });
  it("rend le même ensemble quand rien ne change", () => {
    const later = new Set(["A"]);
    expect(pruneLater(later, [A, B])).toBe(later);
  });
});

describe("statusMessage", () => {
  it("l'échec d'envoi est annoncé en priorité, avec ce qui va se passer", () => {
    expect(statusMessage(true, "A lève la main")).toBe(SEND_FAILED_MESSAGE);
    expect(SEND_FAILED_MESSAGE).toBe(
      "Votre ordinateur n'est plus relié : votre réponse n'est pas partie. La demande sera refusée automatiquement.",
    );
  });
  it("sinon la notification, sinon rien", () => {
    expect(statusMessage(false, "A lève la main")).toBe("A lève la main");
    expect(statusMessage(false, null)).toBe("");
  });
});

describe("focusReturn", () => {
  it("rend le focus au déclencheur s'il existe encore", () => {
    expect(focusReturn("notification", { notification: true, pill: true })).toBe("notification");
    expect(focusReturn("pill", { notification: true, pill: true })).toBe("pill");
  });
  it("sinon la pastille, à défaut le bouton Tâches", () => {
    expect(focusReturn("notification", { notification: false, pill: true })).toBe("pill");
    expect(focusReturn("pill", { notification: false, pill: false })).toBe("tasks");
    expect(focusReturn(null, { notification: true, pill: false })).toBe("tasks");
  });
});

describe("stepFocus", () => {
  it("précédent et suivant, bornés", () => {
    expect(stepFocus([A, B, C], 0, 1)).toEqual({ id: "B", index: 1 });
    expect(stepFocus([A, B, C], 2, 1)).toEqual({ id: "C", index: 2 });
    expect(stepFocus([A, B, C], 0, -1)).toEqual({ id: "A", index: 0 });
  });
});

describe("answerFor", () => {
  it("autoriser n'envoie pas de mot", () => {
    expect(answerFor(true, "salut")).toEqual({ allow: true });
  });
  it("refuser envoie le mot, sans espaces superflus", () => {
    expect(answerFor(false, "  pas ce fichier ")).toEqual({
      allow: false,
      message: "pas ce fichier",
    });
  });
  it("refuser sans mot : pas de message", () => {
    expect(answerFor(false, "   ")).toEqual({ allow: false });
  });
});

describe("shortDetail", () => {
  it("garde un texte court, abrège le long sur une ligne", () => {
    expect(shortDetail("ls")).toBe("ls");
    const long = shortDetail("x".repeat(200));
    expect(long.length).toBeLessThanOrEqual(80);
    expect(long.endsWith("…")).toBe(true);
    expect(shortDetail("a\nb")).toBe("a b");
  });
});
