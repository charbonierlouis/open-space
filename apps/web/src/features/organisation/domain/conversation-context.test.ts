import { describe, expect, it } from "vitest";
import {
  CONTEXT_WINDOW_MESSAGES,
  MAX_SUMMARY_LENGTH,
  buildContextWindow,
  compactConversation,
  summariseMessages,
} from "./conversation-context";
import { startConversation, type Conversation, type ConversationMessage } from "./conversation";

const message = (
  seq: number,
  override: Partial<ConversationMessage> = {},
): ConversationMessage => ({
  id: `m-${seq}`,
  conversationId: "conv-1",
  seq,
  author: seq % 2 === 1 ? "user" : "ceo",
  content: `Message ${seq}`,
  proposal: null,
  createdAt: seq * 10,
  ...override,
});

const messages = (count: number, from = 1) =>
  Array.from({ length: count }, (_, index) => message(from + index));

const conversation = (override: Partial<Conversation> = {}): Conversation => ({
  ...startConversation({ id: "conv-1", now: 1 }),
  ...override,
});

describe("fenêtre de contexte : les N derniers messages plus le résumé des anciens", () => {
  it("garde 10 messages en clair (5 échanges)", () => {
    expect(CONTEXT_WINDOW_MESSAGES).toBe(10);
  });

  it("sous la limite : aucun résumé, tous les messages", () => {
    const window = buildContextWindow(conversation(), messages(4));
    expect(window.summary).toBeNull();
    expect(window.messages.map((m) => m.seq)).toEqual([1, 2, 3, 4]);
  });

  it("renvoie le résumé enregistré et les messages qu'il ne couvre pas", () => {
    const window = buildContextWindow(
      conversation({ summary: "Utilisateur : bonjour", summarizedThrough: 5 }),
      messages(3, 6),
    );
    expect(window.summary).toBe("Utilisateur : bonjour");
    expect(window.messages.map((m) => m.seq)).toEqual([6, 7, 8]);
  });

  it("ne renvoie jamais plus de N messages, même si le résumé est en retard", () => {
    const window = buildContextWindow(conversation(), messages(25));
    expect(window.messages.map((m) => m.seq)).toEqual(
      Array.from({ length: CONTEXT_WINDOW_MESSAGES }, (_, i) => 16 + i),
    );
  });
});

describe("compactConversation : les messages qui sortent de la fenêtre passent dans le résumé", () => {
  it("ne change rien tant que la fenêtre n'est pas dépassée", () => {
    const current = conversation({ lastSeq: 10 });
    expect(compactConversation(current, messages(CONTEXT_WINDOW_MESSAGES), 50)).toEqual(current);
  });

  it("résume les plus anciens non résumés et avance le repère", () => {
    const current = conversation({ lastSeq: 12 });
    const compacted = compactConversation(current, messages(12), 50);
    expect(compacted.summarizedThrough).toBe(2);
    expect(compacted.summary).toBe("Utilisateur : Message 1\nCEO : Message 2");
    expect(compacted.updatedAt).toBe(50);
  });

  it("ajoute au résumé existant sans rien perdre", () => {
    const current = conversation({
      lastSeq: 13,
      summary: "Utilisateur : Message 1\nCEO : Message 2",
      summarizedThrough: 2,
    });
    const compacted = compactConversation(current, messages(11, 3), 50);
    expect(compacted.summarizedThrough).toBe(3);
    expect(compacted.summary).toBe(
      "Utilisateur : Message 1\nCEO : Message 2\nUtilisateur : Message 3",
    );
  });
});

describe("summariseMessages : un résumé déterministe, sans appel au modèle", () => {
  it("une ligne par message, auteur en tête, espaces réduits", () => {
    expect(
      summariseMessages("", [
        message(1, { content: "Où en   est\nl'équipe ?" }),
        message(2, { content: "Tout va bien." }),
      ]),
    ).toBe("Utilisateur : Où en est l'équipe ?\nCEO : Tout va bien.");
  });

  it("coupe chaque message à 200 caractères avec une ellipse", () => {
    const summary = summariseMessages("", [message(1, { content: "a".repeat(500) })]);
    expect(summary).toBe(`Utilisateur : ${"a".repeat(200)}…`);
  });

  it("mentionne la proposition et son sort", () => {
    const task = {
      title: "Page FAQ",
      description: null,
      officeId: "o",
      agentId: "a",
      reason: "r",
    };
    const proposed = (decision: ConversationMessage["proposal"] extends infer P ? P : never) =>
      summariseMessages("", [message(2, { content: "Je propose.", proposal: decision })]);
    expect(proposed({ task, decision: { status: "pending" } })).toBe(
      "CEO : Je propose. [tâche proposée « Page FAQ » : en attente]",
    );
    expect(proposed({ task, decision: { status: "accepted", taskId: "t", at: 1 } })).toContain(
      "acceptée",
    );
    expect(proposed({ task, decision: { status: "declined", at: 1 } })).toContain("refusée");
  });

  it("borné : au-delà de la limite, on retire les plus anciennes lignes entières", () => {
    const many = messages(200).map((m) => ({
      ...m,
      content: `Contenu long ${m.seq} ${"x".repeat(60)}`,
    }));
    const summary = summariseMessages("", many);
    expect(summary.length).toBeLessThanOrEqual(MAX_SUMMARY_LENGTH);
    expect(summary.startsWith("[…]\n")).toBe(true);
    expect(summary).toContain("Contenu long 200");
    expect(summary).not.toContain("Contenu long 1 ");
    // Aucune ligne coupée en deux : chaque ligne commence par un auteur.
    for (const line of summary.split("\n").slice(1)) {
      expect(line).toMatch(/^(Utilisateur|CEO) : /);
    }
  });

  it("est déterministe", () => {
    expect(summariseMessages("a", messages(3))).toBe(summariseMessages("a", messages(3)));
  });
});

describe("recrutement proposé (#302)", () => {
  it("le résumé en garde le métier et le sort", () => {
    const recruitment = {
      profileId: "reviewer",
      jobTitle: "Relectrice de code",
      officeId: "o",
      reason: "r",
    };
    const decision = { status: "accepted", agentId: "a", agentName: "Rose", at: 1 } as const;
    expect(
      summariseMessages("", [
        message(2, { content: "Je propose.", proposal: { recruitment, decision } }),
      ]),
    ).toBe("CEO : Je propose. [recrutement proposé « Relectrice de code » : accepté]");
  });
});
