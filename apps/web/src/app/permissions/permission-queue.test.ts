import { describe, expect, it } from "vitest";
import type { PermissionRequest } from "@/features/agent-sessions/domain/session-events";
import {
  answerFor,
  notificationTarget,
  resolveFocus,
  shortDetail,
  stepFocus,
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

describe("resolveFocus", () => {
  it("garde la demande suivie", () => {
    expect(resolveFocus([A, B], { id: "B", index: 1 })).toEqual({ request: B, index: 1 });
  });
  it("après une réponse, passe à la suivante", () => {
    expect(resolveFocus([B, C], { id: "A", index: 0 })).toEqual({ request: B, index: 0 });
  });
  it("après la dernière, recule sur la précédente ; plus rien : null", () => {
    expect(resolveFocus([A], { id: "B", index: 1 })).toEqual({ request: A, index: 0 });
    expect(resolveFocus([], { id: "A", index: 0 })).toBeNull();
  });
  it("une demande résolue ailleurs disparaît sans action", () => {
    expect(resolveFocus([A, C], { id: "B", index: 1 })?.request).toBe(C);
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
