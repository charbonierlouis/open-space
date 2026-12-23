import { describe, expect, it } from "vitest";
import { conversationMessageFixture } from "../../../testing/organisation-fixtures";
import type { CeoChatState } from "../application/ceo-chat";
import type { ConversationMessage } from "../domain/conversation";
import type {
  ProposalDecision,
  RecruitmentProposalDecision,
  RoutineProposalDecision,
} from "../domain/task-proposal";
import {
  GROUP_GAP_MS,
  availabilityBanner,
  bubbleText,
  lapsedProposalNote,
  composerView,
  exchangeView,
  formatMessageTime,
  groupMessages,
  messagesButtonLabel,
  needsResend,
  proposalCardView,
  proposalCorrections,
  screenOf,
  unreadBadge,
} from "./ceo-chat-view";

const state = (override: Partial<CeoChatState> = {}): CeoChatState => ({
  load: "ready",
  loadError: null,
  conversationId: "conv-1",
  messages: [],
  hasMore: false,
  loadingOlder: false,
  unreadCount: 0,
  availability: "available",
  exchange: null,
  sendError: null,
  proposals: {},
  lapsedProposals: [],
  ...override,
});

const at = (seq: number, author: "user" | "ceo", createdAt: number): ConversationMessage =>
  conversationMessageFixture({ id: `m-${seq}`, seq, author, createdAt, content: `Message ${seq}` });

describe("unreadBadge et libellé du bouton « Messages »", () => {
  it("rien à afficher sans non-lu", () => {
    expect(unreadBadge(0)).toEqual({ visible: false, text: "", label: "" });
    expect(messagesButtonLabel(0)).toBe("Messages");
  });

  it("1 non-lu : au singulier", () => {
    expect(unreadBadge(1)).toEqual({ visible: true, text: "1", label: "1 message non lu" });
    expect(messagesButtonLabel(1)).toBe("Messages, 1 message non lu");
  });

  it("plusieurs : au pluriel, plafonné à 99+ dans la pastille mais pas dans la voix", () => {
    expect(unreadBadge(4)).toEqual({ visible: true, text: "4", label: "4 messages non lus" });
    expect(unreadBadge(99).text).toBe("99");
    expect(unreadBadge(150)).toEqual({ visible: true, text: "99+", label: "150 messages non lus" });
  });

  it("un compte négatif ou fractionnaire n'affiche rien d'absurde", () => {
    expect(unreadBadge(-3).visible).toBe(false);
    expect(unreadBadge(2.7).text).toBe("2");
  });
});

describe("groupMessages : regroupement des messages", () => {
  it("regroupe les messages consécutifs du même auteur, proches dans le temps", () => {
    const groups = groupMessages([at(1, "user", 1_000), at(2, "user", 2_000), at(3, "ceo", 3_000)]);
    expect(groups.map((g) => [g.author, g.messages.map((m) => m.seq)])).toEqual([
      ["user", [1, 2]],
      ["ceo", [3]],
    ]);
  });

  it("sépare un même auteur quand l'écart dépasse GROUP_GAP_MS", () => {
    const groups = groupMessages([at(1, "user", 0), at(2, "user", GROUP_GAP_MS + 1)]);
    expect(groups).toHaveLength(2);
    expect(groupMessages([at(1, "user", 0), at(2, "user", GROUP_GAP_MS)])).toHaveLength(1);
  });

  it("nomme l'auteur et date le groupe par son premier message", () => {
    const [group] = groupMessages([at(1, "ceo", 5_000), at(2, "ceo", 6_000)]);
    expect(group).toMatchObject({ author: "ceo", authorLabel: "CEO", startedAt: 5_000 });
    expect(groupMessages([at(1, "user", 1)])[0]?.authorLabel).toBe("Vous");
    expect(group?.key).toBe("m-1");
  });

  it("aucun message : aucun groupe", () => {
    expect(groupMessages([])).toEqual([]);
  });
});

describe("formatMessageTime", () => {
  const noon = Date.UTC(2026, 11, 11, 14, 5);
  it("même jour : l'heure seule, dans le fuseau demandé", () => {
    expect(formatMessageTime(noon, noon + 60_000, "UTC")).toBe("14:05");
    expect(formatMessageTime(noon, noon + 60_000, "Asia/Tokyo")).toBe("23:05");
  });

  it("un autre jour : la date et l'heure", () => {
    const label = formatMessageTime(noon, noon + 2 * 86_400_000, "UTC");
    expect(label).toMatch(/11/);
    expect(label).toMatch(/déc/);
    expect(label).toMatch(/14:05/);
  });

  it("un fuseau inconnu retombe sur UTC", () => {
    expect(formatMessageTime(noon, noon, "Pas/Un_Fuseau")).toBe("14:05");
  });
});

describe("availabilityBanner : le CEO est-il disponible ?", () => {
  it("disponible quand l'ordinateur est relié", () => {
    expect(availabilityBanner("available")).toEqual({
      tone: "ok",
      title: "Le CEO est disponible",
      detail: null,
    });
  });

  it("ordinateur non relié : on peut écrire, le CEO répondra plus tard", () => {
    expect(availabilityBanner("offline")).toMatchObject({
      tone: "waiting",
      title: "Ordinateur non relié",
      detail: "Le CEO répondra quand votre ordinateur sera relié.",
    });
  });

  it("assistant trop ancien : mettre à jour", () => {
    expect(availabilityBanner("outdated")).toMatchObject({
      tone: "blocked",
      title: "CEO indisponible",
      detail: expect.stringMatching(/mettez à jour l'assistant/i),
    });
  });
});

describe("screenOf : états de la fenêtre", () => {
  it("chargement, erreur, vide, discussion", () => {
    expect(screenOf(state({ load: "idle" }))).toBe("loading");
    expect(screenOf(state({ load: "loading" }))).toBe("loading");
    expect(screenOf(state({ load: "error", loadError: "boum" }))).toBe("error");
    expect(screenOf(state())).toBe("empty");
    expect(screenOf(state({ messages: [at(1, "user", 1)] }))).toBe("conversation");
  });

  it("une réponse en cours rend la discussion visible même sans message chargé", () => {
    expect(screenOf(state({ exchange: { phase: "preparing", messageId: "m" } }))).toBe(
      "conversation",
    );
  });
});

describe("exchangeView : ce que montre le fil pendant un échange", () => {
  it("rien sans échange", () => {
    expect(exchangeView(null)).toBeNull();
  });

  it("le CEO écrit… tant qu'aucun texte n'est arrivé", () => {
    expect(exchangeView({ phase: "preparing", messageId: "m" })).toEqual({
      kind: "typing",
      label: "Le CEO écrit…",
    });
    expect(
      exchangeView({ phase: "writing", messageId: "m", requestId: "r", text: "", proposal: null }),
    ).toEqual({ kind: "typing", label: "Le CEO écrit…" });
  });

  it("le texte au fil de l'eau, tel quel", () => {
    expect(
      exchangeView({
        phase: "writing",
        messageId: "m",
        requestId: "r",
        text: "<b>Bonjour</b>",
        proposal: null,
      }),
    ).toEqual({ kind: "streaming", text: "<b>Bonjour</b>", label: "Le CEO écrit…" });
  });

  it("en attente de l'ordinateur", () => {
    expect(exchangeView({ phase: "queued", messageId: "m" })).toEqual({
      kind: "queued",
      label: "Le CEO répondra quand votre ordinateur sera relié.",
    });
  });

  it("un échec propose de renvoyer", () => {
    expect(
      exchangeView({
        phase: "failed",
        messageId: "m",
        reason: "timeout",
        message: "Le CEO a mis trop de temps à répondre.",
        canRetry: true,
      }),
    ).toEqual({
      kind: "failed",
      message: "Le CEO a mis trop de temps à répondre.",
      retryLabel: "Renvoyer",
      needsClaudeLogin: false,
    });
    expect(
      exchangeView({
        phase: "failed",
        messageId: "m",
        reason: "timeout",
        message: "x",
        canRetry: false,
      }),
    ).toMatchObject({ kind: "failed", retryLabel: null });
  });
});

describe("exchangeView : Claude non connecté (#216)", () => {
  it("l'échec invite à se connecter et à renvoyer le message, sans erreur brute", () => {
    expect(
      exchangeView({
        phase: "failed",
        messageId: "m",
        reason: "not_signed_in",
        message:
          "Claude n'est pas connecté sur cet ordinateur. Connectez-le, puis renvoyez votre message.",
        canRetry: true,
      }),
    ).toEqual({
      kind: "failed",
      message: "Claude n'est pas connecté sur cet ordinateur",
      detail: "Le CEO n'a pas pu lire votre message. Connectez Claude, puis renvoyez-le.",
      retryLabel: "Renvoyer le message",
      needsClaudeLogin: true,
    });
  });
});

describe("composerView : champ de saisie et envoi", () => {
  const input = (override: Partial<Parameters<typeof composerView>[0]> = {}) => ({
    text: "Bonjour",
    availability: "available" as const,
    exchange: null,
    ...override,
  });

  it("envoyable quand le texte n'est pas vide", () => {
    expect(composerView(input())).toMatchObject({
      canSend: true,
      disabled: false,
      overLimit: false,
    });
    expect(composerView(input({ text: "   \n" })).canSend).toBe(false);
  });

  it("hors connexion on peut écrire : le message partira à la reconnexion", () => {
    const view = composerView(input({ availability: "offline" }));
    expect(view).toMatchObject({ canSend: true, disabled: false });
    expect(view.placeholder).toMatch(/partira/i);
  });

  it("assistant trop ancien : champ et envoi désactivés", () => {
    expect(composerView(input({ availability: "outdated" }))).toMatchObject({
      canSend: false,
      disabled: true,
    });
  });

  it("une réponse en cours ou un envoi en attente bloque un second envoi, pas la saisie", () => {
    for (const exchange of [
      { phase: "preparing" as const, messageId: "m" },
      { phase: "writing" as const, messageId: "m", requestId: "r", text: "", proposal: null },
      { phase: "queued" as const, messageId: "m" },
    ]) {
      expect(composerView(input({ exchange }))).toMatchObject({ canSend: false, disabled: false });
    }
    const failed = {
      phase: "failed" as const,
      messageId: "m",
      reason: "timeout" as const,
      message: "x",
      canRetry: true,
    };
    expect(composerView(input({ exchange: failed })).canSend).toBe(true);
  });

  it("compte les caractères restants près de la limite de 2 000 et refuse au-delà", () => {
    expect(composerView(input({ text: "x".repeat(100) })).counter).toBeNull();
    expect(composerView(input({ text: "x".repeat(1_900) })).counter).toBe(
      "100 caractères restants",
    );
    expect(composerView(input({ text: "x".repeat(1_999) })).counter).toBe("1 caractère restant");
    const over = composerView(input({ text: "x".repeat(2_005) }));
    expect(over).toMatchObject({ canSend: false, overLimit: true });
    expect(over.counter).toBe("5 caractères en trop");
  });
});

describe("needsResend : message resté sans réponse", () => {
  it("le dernier message est celui de l'utilisateur, sans échange en cours", () => {
    expect(needsResend(state({ messages: [at(1, "user", 1)] }))).toBe(true);
  });

  it("pas quand le CEO a répondu, qu'un échange existe ou que le CEO est indisponible", () => {
    expect(needsResend(state({ messages: [at(1, "user", 1), at(2, "ceo", 2)] }))).toBe(false);
    expect(
      needsResend(
        state({
          messages: [at(1, "user", 1)],
          exchange: { phase: "queued", messageId: "m-1" },
        }),
      ),
    ).toBe(false);
    expect(needsResend(state({ messages: [at(1, "user", 1)], availability: "outdated" }))).toBe(
      false,
    );
    expect(needsResend(state())).toBe(false);
  });
});

const NOW = Date.UTC(2026, 11, 14, 8, 0);
const cardView = (
  message: ConversationMessage,
  progress: Parameters<typeof proposalCardView>[1],
  directory: Parameters<typeof proposalCardView>[2],
) => proposalCardView(message, progress, directory, NOW);

describe("proposalCardView : la carte « Tâche proposée »", () => {
  const proposed = (decision: ProposalDecision) =>
    conversationMessageFixture({
      id: "m-9",
      author: "ceo",
      proposal: {
        task: {
          title: "Page FAQ",
          description: "Rédiger la FAQ.",
          officeId: "studio",
          agentId: "camille",
          reason: "Camille connaît le site.",
        },
        decision,
      },
    });
  const directory = {
    officeName: (id: string) => (id === "studio" ? "Studio Web" : null),
    agentName: (id: string) => (id === "camille" ? "Camille" : null),
  };
  const idle = { busy: false, error: null };

  it("en attente : le titre, le bureau, l'agent, la raison et les trois actions", () => {
    const card = cardView(proposed({ status: "pending" }), idle, directory)!;
    expect(card).toMatchObject({
      title: "Page FAQ",
      description: "Rédiger la FAQ.",
      officeName: "Studio Web",
      agentName: "Camille",
      reason: "Camille connaît le site.",
      status: "pending",
      statusLabel: null,
      error: null,
      actions: { create: true, edit: true, decline: true },
      taskId: null,
    });
  });

  it("occupée : aucune action, le bouton Créer annonce l'attente", () => {
    const card = cardView(proposed({ status: "pending" }), { busy: true, error: null }, directory)!;
    expect(card.actions).toEqual({ create: false, edit: false, decline: false });
    expect(card.createLabel).toBe("Création…");
  });

  it("acceptée : état et lien vers la tâche créée, plus d'action", () => {
    const card = cardView(proposed({ status: "accepted", taskId: "t-7", at: 1 }), idle, directory)!;
    expect(card).toMatchObject({
      status: "accepted",
      statusLabel: "Tâche créée",
      taskId: "t-7",
      actions: { create: false, edit: false, decline: false },
    });
  });

  it("refusée : état, plus d'action", () => {
    expect(cardView(proposed({ status: "declined", at: 1 }), idle, directory)).toMatchObject({
      status: "declined",
      statusLabel: "Proposition refusée",
      actions: { create: false, edit: false, decline: false },
    });
  });

  it("l'erreur du serveur reste affichée, la carte reste en attente", () => {
    const card = cardView(
      proposed({ status: "pending" }),
      { busy: false, error: "Agent introuvable." },
      directory,
    )!;
    expect(card.error).toBe("Agent introuvable.");
    expect(card.actions.create).toBe(true);
  });

  it("un bureau ou un agent retiré depuis est nommé sans planter", () => {
    const message = conversationMessageFixture({
      author: "ceo",
      proposal: {
        task: { title: "T", description: null, officeId: "parti", agentId: "parti", reason: "r" },
        decision: { status: "pending" },
      },
    });
    expect(cardView(message, idle, directory)).toMatchObject({
      officeName: "Bureau retiré",
      agentName: "Agent retiré",
      description: null,
    });
  });

  it("un message sans proposition n'a pas de carte", () => {
    expect(cardView(conversationMessageFixture(), idle, directory)).toBeNull();
  });
});

describe("proposalCardView : la carte « Routine proposée »", () => {
  const routine = {
    title: "Rapport hebdomadaire",
    description: "Résumer les ventes de la semaine.",
    officeId: "studio",
    agentId: "camille",
    schedule: { kind: "weekly", days: [1, 3], time: { hour: 9, minute: 0 } },
    timeZone: "Europe/Paris",
    reason: "Camille suit les ventes.",
  } as const;
  const proposed = (decision: RoutineProposalDecision, timeZone: string = routine.timeZone) =>
    conversationMessageFixture({
      id: "m-9",
      author: "ceo",
      proposal: { routine: { ...routine, timeZone }, decision },
    });
  const directory = {
    officeName: (id: string) => (id === "studio" ? "Studio Web" : null),
    agentName: (id: string) => (id === "camille" ? "Camille" : null),
  };
  const idle = { busy: false, error: null };

  it("en attente : les six informations, trois prochaines exécutions, Créer et Non merci (pas de Modifier)", () => {
    expect(cardView(proposed({ status: "pending" }), idle, directory)).toMatchObject({
      kind: "routine",
      title: "Rapport hebdomadaire",
      description: "Résumer les ventes de la semaine.",
      officeName: "Studio Web",
      agentName: "Camille",
      reason: "Camille suit les ventes.",
      schedule: "Lun., mer. à 9:00",
      nextRuns: [
        "mercredi 16 décembre à 9:00",
        "lundi 21 décembre à 9:00",
        "mercredi 23 décembre à 9:00",
      ],
      status: "pending",
      statusLabel: null,
      createLabel: "Créer la routine",
      taskId: null,
      routineId: null,
      actions: { create: true, edit: false, decline: true },
    });
  });

  it("les exécutions se lisent dans le fuseau de la proposition, pas celui de l'ordinateur", () => {
    // Lundi 9:00 à New York = 14:00 UTC, après « maintenant » (lundi 8:00 UTC) : la première est le jour même.
    const card = cardView(proposed({ status: "pending" }, "America/New_York"), idle, directory);
    expect(card?.nextRuns[0]).toBe("lundi 14 décembre à 9:00");
  });

  it("fuseau inconnu (« Foo/Bar ») : la carte s'affiche sans les exécutions à venir", () => {
    const card = cardView(proposed({ status: "pending" }, "Foo/Bar"), idle, directory);
    expect(card).toMatchObject({ title: "Rapport hebdomadaire", nextRuns: [] });
    expect(card?.actions).toEqual({ create: true, edit: false, decline: true });
  });

  it("occupée : aucune action, le bouton Créer annonce l'attente", () => {
    const card = cardView(proposed({ status: "pending" }), { busy: true, error: null }, directory)!;
    expect(card.actions).toEqual({ create: false, edit: false, decline: false });
    expect(card.createLabel).toBe("Création…");
  });

  it("acceptée : état « Routine créée », routine liée, plus d'action", () => {
    expect(
      cardView(proposed({ status: "accepted", routineId: "ro-7", at: 1 }), idle, directory),
    ).toMatchObject({
      status: "accepted",
      statusLabel: "Routine créée",
      routineId: "ro-7",
      taskId: null,
      actions: { create: false, edit: false, decline: false },
    });
  });

  it("refusée : état, plus d'action", () => {
    expect(cardView(proposed({ status: "declined", at: 1 }), idle, directory)).toMatchObject({
      status: "declined",
      statusLabel: "Proposition refusée",
      actions: { create: false, edit: false, decline: false },
    });
  });

  it("l'erreur du serveur reste affichée, la carte reste en attente", () => {
    const card = cardView(
      proposed({ status: "pending" }),
      { busy: false, error: "Agent introuvable." },
      directory,
    )!;
    expect(card.error).toBe("Agent introuvable.");
    expect(card.actions.create).toBe(true);
  });

  it("une carte de tâche garde sa forme : kind task, ni planning ni exécutions", () => {
    const task = conversationMessageFixture({
      author: "ceo",
      proposal: {
        task: {
          title: "T",
          description: null,
          officeId: "studio",
          agentId: "camille",
          reason: "r",
        },
        decision: { status: "pending" },
      },
    });
    expect(cardView(task, idle, directory)).toMatchObject({
      kind: "task",
      schedule: null,
      nextRuns: [],
      createLabel: "Créer la tâche",
      actions: { create: true, edit: true, decline: true },
    });
  });
});

describe("proposalCorrections : « Modifier » avant de créer", () => {
  const original = {
    title: "Page FAQ",
    description: "Rédiger la FAQ.",
    officeId: "studio",
    agentId: "camille",
  };
  const team = [
    { agentId: "camille", officeId: "studio" },
    { agentId: "boris", officeId: "api" },
  ];

  it("sans changement : aucune correction", () => {
    expect(proposalCorrections(original, { ...original }, team)).toEqual({ ok: true, value: {} });
  });

  it("n'envoie que ce qui a changé, titre rogné", () => {
    expect(proposalCorrections(original, { ...original, title: "  FAQ complète " }, team)).toEqual({
      ok: true,
      value: { title: "FAQ complète" },
    });
    expect(
      proposalCorrections(original, { ...original, description: "Autre texte" }, team),
    ).toEqual({ ok: true, value: { description: "Autre texte" } });
  });

  it("changer d'agent change aussi le bureau, celui de l'agent", () => {
    expect(proposalCorrections(original, { ...original, agentId: "boris" }, team)).toEqual({
      ok: true,
      value: { agentId: "boris", officeId: "api" },
    });
  });

  it("refuse un titre vide ou trop long, et un agent hors équipe", () => {
    expect(proposalCorrections(original, { ...original, title: "  " }, team)).toEqual({
      ok: false,
      errors: { title: "Donnez un titre à la tâche." },
    });
    expect(proposalCorrections(original, { ...original, title: "t".repeat(201) }, team)).toEqual({
      ok: false,
      errors: { title: "Le titre ne doit pas dépasser 200 caractères." },
    });
    expect(proposalCorrections(original, { ...original, agentId: "fantome" }, team)).toEqual({
      ok: false,
      errors: { agentId: "Choisissez un agent de l'équipe." },
    });
  });
});

describe("bubbleText : la réponse du CEO réduite à sa carte n'a pas de bulle vide", () => {
  it("rend le texte du message, ou null quand il est vide (carte seule)", () => {
    expect(bubbleText(conversationMessageFixture({ author: "ceo", content: "Bonjour" }))).toBe(
      "Bonjour",
    );
    expect(bubbleText(conversationMessageFixture({ author: "ceo", content: "" }))).toBeNull();
  });
});

describe("lapsedProposalNote : la proposition retirée de la réponse est signalée", () => {
  it("une mention pour le message dont la proposition n'est plus valable, rien sinon", () => {
    const current = state({ lapsedProposals: ["m-2"] });
    expect(lapsedProposalNote(current, "m-2")).toBe("La proposition n'est plus valable.");
    expect(lapsedProposalNote(current, "m-1")).toBeNull();
  });
});

describe("proposalCardView : la carte « Recrutement proposé » (#304)", () => {
  const recruitment = {
    profileId: "reviewer",
    jobTitle: "Relectrice de code",
    officeId: "studio",
    reason: "Personne ne relit.",
  };
  const directory = {
    officeName: (id: string) => (id === "studio" ? "Studio Web" : null),
    agentName: () => null,
  };
  const idle = { busy: false, error: null };
  const proposed = (decision: RecruitmentProposalDecision) =>
    conversationMessageFixture({ author: "ceo", proposal: { recruitment, decision } });

  it("en attente : métier, bureau, raison, Accepter et Refuser ; ni agent ni « Modifier »", () => {
    expect(cardView(proposed({ status: "pending" }), idle, directory)).toMatchObject({
      kind: "recruitment",
      kindLabel: "Recrutement proposé",
      title: "Relectrice de code",
      description: null,
      officeName: "Studio Web",
      agentName: null,
      reason: "Personne ne relit.",
      statusLabel: null,
      createLabel: "Accepter",
      declineLabel: "Refuser",
      actions: { create: true, edit: false, decline: true },
    });
  });

  it("acceptée : le nom final vient de la décision, même si l'agent est parti depuis", () => {
    const decision = { status: "accepted", agentId: "a", agentName: "Rose (2)", at: 1 } as const;
    expect(cardView(proposed(decision), idle, directory)).toMatchObject({
      status: "accepted",
      statusLabel: "Accepté : Rose (2) a rejoint l'équipe",
      actions: { create: false, edit: false, decline: false },
    });
  });

  it("refusée, et occupée pendant l'appel", () => {
    expect(cardView(proposed({ status: "declined", at: 1 }), idle, directory)?.statusLabel).toBe(
      "Refusé",
    );
    const busy = { busy: true, error: null };
    expect(cardView(proposed({ status: "pending" }), busy, directory)).toMatchObject({
      createLabel: "Recrutement…",
      actions: { create: false, edit: false, decline: false },
    });
  });

  it("refus en cours : aucune action, et le bouton Accepter n'annonce pas de recrutement", () => {
    const declining = { busy: true, declining: true, error: null };
    expect(cardView(proposed({ status: "pending" }), declining, directory)).toMatchObject({
      createLabel: "Accepter",
      declineLabel: "Refuser",
      actions: { create: false, edit: false, decline: false },
    });
  });
});
