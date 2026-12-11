import type { CeoTaskProposal } from "@open-space/shared/domain";
import { beforeEach, describe, expect, it } from "vitest";
import { FakeCeoChatLink } from "../../../testing/fake-ceo-chat-link";
import { FakeClock } from "../../../testing/fake-clock";
import { FakeConversationApi } from "../../../testing/fake-conversation-api";
import { FakeOrganisationApi } from "../../../testing/fake-organisation-api";
import { flush } from "../../../testing/flush";
import {
  agentFixture,
  conversationMessageFixture,
  officeFixture,
  routineListingFixture,
  taskFixture,
} from "../../../testing/organisation-fixtures";
import { SequentialIdGenerator } from "../../../testing/sequential-id-generator";
import type { ConversationMessage } from "../domain/conversation";
import { err, ok } from "../domain/result";
import type { TaskView } from "../domain/task";
import { CeoChat } from "./ceo-chat";

const ceoOffice = officeFixture({ id: "ceo-office", kind: "ceo", name: "Bureau du CEO" });
const studio = officeFixture({ id: "studio", name: "Studio Web", slot: { x: 1, y: 0 } });
const ceo = agentFixture({
  id: "ceo",
  kind: "ceo",
  name: "CEO",
  officeId: "ceo-office",
  model: "opus",
});
const camille = agentFixture({
  id: "camille",
  name: "Camille",
  role: "Dév front",
  officeId: "studio",
});

const PROPOSAL: CeoTaskProposal = {
  title: "Page FAQ",
  description: "Rédiger la FAQ.",
  officeId: "studio",
  agentId: "camille",
  reason: "Camille connaît le site.",
};

describe("CeoChat (discussion avec le CEO côté navigateur)", () => {
  let api: FakeConversationApi;
  let org: FakeOrganisationApi;
  let link: FakeCeoChatLink;
  let chat: CeoChat;
  let created: TaskView[];
  let stop: () => void;
  let routineFailure = false;

  const state = () => chat.getState();
  const reply = (
    requestId: string,
    text = "Tout va bien.",
    proposal: CeoTaskProposal | null = null,
  ) => link.emit({ type: "done", requestId, text, truncated: false, proposal });
  const lastRequestId = () => link.sent.at(-1)!.requestId;

  beforeEach(() => {
    api = new FakeConversationApi();
    org = new FakeOrganisationApi({
      offices: [ceoOffice, studio],
      agents: [ceo, camille],
      tasks: [taskFixture({ id: "t1", title: "Écrire", officeId: "studio", agentId: "camille" })],
    });
    link = new FakeCeoChatLink();
    created = [];
    routineFailure = false;
    chat = new CeoChat({
      conversation: api,
      organisation: org,
      routines: {
        list: async () =>
          routineFailure
            ? err({ kind: "unavailable" })
            : ok([
                routineListingFixture({
                  officeId: "studio",
                  assignee: { kind: "agent", agentId: "camille" },
                }),
              ]),
      },
      link,
      ids: new SequentialIdGenerator("req"),
      clock: new FakeClock(5_000),
      timeZone: () => "Europe/Paris",
      onTaskCreated: (task) => created.push(task),
    });
    chat.setAvailability("available");
    stop = chat.start();
  });

  describe("historique et non-lus", () => {
    it("charge l'historique à l'ouverture, du plus ancien au plus récent, et marque tout comme lu", async () => {
      api.seed(
        conversationMessageFixture({ id: "a", seq: 1, content: "Salut" }),
        conversationMessageFixture({ id: "b", seq: 2, author: "ceo", content: "Bonjour !" }),
      );
      api.unreadCount = 1;
      await chat.open();
      expect(state().load).toBe("ready");
      expect(state().messages.map((m) => m.id)).toEqual(["a", "b"]);
      expect(state().unreadCount).toBe(0);
      expect(api.callsOf("markRead")).toHaveLength(1);
    });

    it("signale l'échec du chargement et permet de recharger", async () => {
      api.failNext("history", { kind: "unavailable" });
      await chat.open();
      expect(state().load).toBe("error");
      expect(state().loadError).toMatch(/historique/i);
      await chat.open();
      expect(state().load).toBe("ready");
    });

    it("charge les messages plus anciens vers le haut, sans doublon", async () => {
      api.pageSize = 2;
      api.seed(
        ...[1, 2, 3, 4, 5].map((seq) =>
          conversationMessageFixture({ id: `m-${seq}`, seq, content: `Message ${seq}` }),
        ),
      );
      await chat.open();
      expect(state().messages.map((m) => m.seq)).toEqual([4, 5]);
      expect(state().hasMore).toBe(true);
      await chat.loadOlder();
      expect(state().messages.map((m) => m.seq)).toEqual([2, 3, 4, 5]);
      await chat.loadOlder();
      expect(state().messages.map((m) => m.seq)).toEqual([1, 2, 3, 4, 5]);
      expect(state().hasMore).toBe(false);
    });

    it("rafraîchit le badge sans marquer lu tant que la fenêtre est fermée", async () => {
      api.unreadCount = 3;
      await chat.refreshUnread();
      expect(state().unreadCount).toBe(3);
      expect(api.callsOf("markRead")).toHaveLength(0);
    });

    it("une réponse reçue fenêtre fermée devient un non-lu ; ouverte, elle est lue", async () => {
      await chat.send("Bonjour");
      reply(lastRequestId());
      await flush();
      expect(state().unreadCount).toBe(1);
      await chat.open();
      expect(state().unreadCount).toBe(0);
      chat.close();
      await chat.send("Et ensuite ?");
      reply(lastRequestId(), "Rien.");
      await flush();
      expect(state().unreadCount).toBe(1);
    });

    it("garde un état utilisable quand le badge ne peut pas être lu", async () => {
      api.failNext("history", { kind: "unavailable" });
      await chat.refreshUnread();
      expect(state().unreadCount).toBe(0);
      expect(state().load).toBe("idle");
    });
  });

  describe("envoi d'un message", () => {
    it("enregistre le message puis envoie ceo.message avec l'historique, le résumé, le contexte et le modèle du CEO", async () => {
      api.seed(
        conversationMessageFixture({ id: "a", seq: 1, content: "Salut" }),
        conversationMessageFixture({ id: "b", seq: 2, author: "ceo", content: "Bonjour !" }),
      );
      api.summary = "Utilisateur : tout début";
      await chat.open();
      await chat.send("  Où en est l'équipe ?  ");
      expect(api.callsOf("send")).toEqual(["  Où en est l'équipe ?  "]);
      expect(state().messages.at(-1)).toMatchObject({
        author: "user",
        content: "Où en est l'équipe ?",
      });
      const request = link.sent[0]!;
      expect(request).toMatchObject({
        requestId: "req-1",
        message: "Où en est l'équipe ?",
        history: [
          { author: "user", text: "Salut" },
          { author: "ceo", text: "Bonjour !" },
        ],
        summary: "Utilisateur : tout début",
        model: "opus",
      });
      expect(request.context).toMatchObject({
        now: 5_000,
        timeZone: "Europe/Paris",
        offices: [{ officeId: "ceo-office" }, { officeId: "studio", name: "Studio Web" }],
        team: [{ agentId: "camille", officeId: "studio" }],
        tasks: [{ taskId: "t1", title: "Écrire" }],
        routines: [{ assigneeName: "Camille" }],
      });
      expect(state().exchange).toMatchObject({ phase: "writing", requestId: "req-1", text: "" });
    });

    it("la requête est réduite selon la mesure du lien : les plus anciens messages partent d'abord", async () => {
      api.seed(
        ...[1, 2, 3, 4].map((seq) =>
          conversationMessageFixture({
            id: `h-${seq}`,
            seq,
            author: seq % 2 === 1 ? "user" : "ceo",
            content: `Tour ${seq}`,
          }),
        ),
      );
      link.fitsRule = (request) => request.history.length <= 2;
      await chat.open();
      await chat.send("Et maintenant ?");
      expect(link.sent[0]?.history.map((turn) => turn.text)).toEqual(["Tour 3", "Tour 4"]);
    });

    it("n'envoie rien de plus qu'une réponse à la fois", async () => {
      await chat.send("Un");
      await chat.send("Deux");
      expect(api.callsOf("send")).toHaveLength(1);
      expect(link.sent).toHaveLength(1);
    });

    it("refuse un message vide ou trop long sans appeler le serveur", async () => {
      await chat.send("   ");
      await chat.send("x".repeat(2_001));
      expect(api.callsOf("send")).toHaveLength(0);
      expect(state().sendError).toMatch(/2\s?000/);
    });

    it("signale un refus du serveur et n'ouvre aucun échange", async () => {
      api.failNext("send", { kind: "unavailable" });
      await chat.send("Bonjour");
      expect(state().sendError).toMatch(/serveur/i);
      expect(state().exchange).toBeNull();
      expect(link.sent).toHaveLength(0);
      expect(state().messages).toEqual([]);
    });

    it("sans routines lisibles, le CEO répond quand même avec le reste du contexte", async () => {
      routineFailure = true;
      await chat.send("Bonjour");
      expect(link.sent[0]!.context.routines).toEqual([]);
    });

    it("échec de lecture de l'entreprise : l'échange échoue et peut être renvoyé", async () => {
      org.readFailure = { kind: "unavailable" };
      await chat.send("Bonjour");
      expect(link.sent).toHaveLength(0);
      expect(state().exchange).toMatchObject({ phase: "failed", canRetry: true });
      org.readFailure = null;
      await chat.retry();
      expect(link.sent).toHaveLength(1);
      expect(state().exchange).toMatchObject({ phase: "writing" });
      expect(api.callsOf("send")).toHaveLength(1);
    });
  });

  describe("réponse au fil de l'eau", () => {
    it("affiche le texte reçu sans l'enregistrer, puis enregistre le texte final et la proposition", async () => {
      await chat.send("Il faudrait une page FAQ");
      const id = lastRequestId();
      link.emit({ type: "delta", requestId: id, seq: 0, text: "Je pro" });
      link.emit({ type: "delta", requestId: id, seq: 1, text: "pose" });
      expect(state().exchange).toMatchObject({ phase: "writing", text: "Je propose" });
      expect(api.callsOf("recordReply")).toHaveLength(0);
      link.emit({ type: "proposal", requestId: id, proposal: PROPOSAL });
      expect(state().exchange).toMatchObject({ proposal: PROPOSAL });
      link.emit({
        type: "done",
        requestId: id,
        text: "Je propose une page FAQ.",
        truncated: false,
        proposal: PROPOSAL,
      });
      await flush();
      expect(api.callsOf("recordReply")).toEqual([
        {
          conversationId: "conv-1",
          requestId: id,
          content: "Je propose une page FAQ.",
          proposal: PROPOSAL,
        },
      ]);
      expect(state().exchange).toBeNull();
      const last = state().messages.at(-1)!;
      expect(last).toMatchObject({ author: "ceo", content: "Je propose une page FAQ." });
      expect(last.proposal).toMatchObject({
        task: { title: "Page FAQ", agentId: "camille" },
        decision: { status: "pending" },
      });
    });

    it("ceo.done fait foi : une proposition vue au fil de l'eau mais absente de done n'est pas enregistrée", async () => {
      await chat.send("Bonjour");
      const id = lastRequestId();
      link.emit({ type: "proposal", requestId: id, proposal: PROPOSAL });
      reply(id, "Finalement non.");
      await flush();
      expect(api.callsOf("recordReply")).toEqual([
        { conversationId: "conv-1", requestId: id, content: "Finalement non.", proposal: null },
      ]);
    });

    it("une réponse réduite à sa proposition (texte vide) est enregistrée : la carte seule", async () => {
      await chat.send("Il faudrait une page FAQ");
      reply(lastRequestId(), "", PROPOSAL);
      await flush();
      expect(state().messages.at(-1)).toMatchObject({
        author: "ceo",
        content: "",
        proposal: { decision: { status: "pending" } },
      });
      expect(state().exchange).toBeNull();
    });

    it("la proposition devenue invalide pendant la réponse : le texte est enregistré, l'onglet le sait", async () => {
      api.dropProposals = true;
      await chat.send("Il faudrait une page FAQ");
      reply(lastRequestId(), "Je propose Camille.", PROPOSAL);
      await flush();
      const last = state().messages.at(-1)!;
      expect(last).toMatchObject({ author: "ceo", content: "Je propose Camille.", proposal: null });
      expect(state().lapsedProposals).toEqual([last.id]);
      expect(state().exchange).toBeNull();
    });

    it("ignore les notices d'une autre demande", async () => {
      await chat.send("Bonjour");
      link.emit({ type: "delta", requestId: "autre", seq: 0, text: "intrus" });
      reply("autre");
      await flush();
      expect(state().exchange).toMatchObject({ phase: "writing", text: "" });
      expect(api.callsOf("recordReply")).toHaveLength(0);
    });

    it("garde le message de l'utilisateur et propose de renvoyer quand le CEO échoue ; rien de partiel n'est enregistré", async () => {
      await chat.send("Bonjour");
      const id = lastRequestId();
      link.emit({ type: "delta", requestId: id, seq: 0, text: "Début de répon" });
      link.emit({ type: "failed", requestId: id, reason: "timeout", message: "Délai dépassé." });
      expect(state().exchange).toMatchObject({
        phase: "failed",
        reason: "timeout",
        canRetry: true,
      });
      expect(state().exchange).not.toHaveProperty("text");
      expect(api.callsOf("recordReply")).toHaveLength(0);
      expect(state().messages.at(-1)).toMatchObject({ author: "user", content: "Bonjour" });
      await chat.retry();
      expect(link.sent).toHaveLength(2);
      expect(link.sent[1]).toMatchObject({ requestId: "req-2", message: "Bonjour", history: [] });
      expect(api.callsOf("send")).toHaveLength(1);
      expect(state().exchange).toMatchObject({ phase: "writing", requestId: "req-2" });
    });

    it("la perte de la connexion en cours de réponse est un échec à renvoyer", async () => {
      await chat.send("Bonjour");
      link.emit({ type: "delta", requestId: lastRequestId(), seq: 0, text: "Début" });
      link.emit({ type: "unlinked" });
      expect(state().exchange).toMatchObject({ phase: "failed", canRetry: true });
      expect(api.callsOf("recordReply")).toHaveLength(0);
    });

    it("la réponse reçue mais non enregistrée est signalée et peut être redemandée", async () => {
      await chat.send("Bonjour");
      api.failNext("recordReply", { kind: "unavailable" });
      reply(lastRequestId());
      await flush();
      expect(state().exchange).toMatchObject({ phase: "failed", canRetry: true });
      expect(state().messages.map((m) => m.author)).toEqual(["user"]);
    });

    it("une réponse destinée à une conversation terminée entre-temps est ignorée sans erreur", async () => {
      await chat.send("Bonjour");
      api.failNext("recordReply", {
        kind: "rejected",
        code: "conversation_closed",
        message: "Cette conversation est terminée.",
      });
      reply(lastRequestId());
      await flush();
      expect(state().exchange).toBeNull();
      expect(state().messages.map((m) => m.author)).toEqual(["user"]);
    });
  });

  describe("annulation", () => {
    it("Arrêter demande l'annulation ; la réponse annulée disparaît sans message d'erreur", async () => {
      await chat.send("Bonjour");
      const id = lastRequestId();
      link.emit({ type: "delta", requestId: id, seq: 0, text: "Début" });
      chat.cancel();
      expect(link.cancelled).toEqual([id]);
      link.emit({ type: "failed", requestId: id, reason: "cancelled", message: "Arrêtée." });
      expect(state().exchange).toBeNull();
      expect(api.callsOf("recordReply")).toHaveLength(0);
    });

    it("annuler un envoi en attente d'ordinateur l'abandonne ; le message reste à renvoyer", async () => {
      chat.setAvailability("offline");
      await chat.send("Bonjour");
      chat.cancel();
      expect(state().exchange).toMatchObject({ phase: "failed", canRetry: true });
      chat.setAvailability("available");
      await flush();
      expect(link.sent).toHaveLength(0);
    });
  });

  describe("ordinateur non relié ou assistant trop ancien", () => {
    it("enregistre le message, l'indique en attente et l'envoie dès que l'ordinateur est relié", async () => {
      chat.setAvailability("offline");
      await chat.send("Bonjour");
      expect(api.callsOf("send")).toHaveLength(1);
      expect(state().exchange).toMatchObject({ phase: "queued" });
      expect(link.sent).toHaveLength(0);
      chat.setAvailability("available");
      await flush();
      expect(link.sent).toHaveLength(1);
      expect(state().exchange).toMatchObject({ phase: "writing" });
      chat.setAvailability("offline");
      chat.setAvailability("available");
      await flush();
      expect(link.sent).toHaveLength(1);
    });

    it("une liaison perdue entre la préparation et l'envoi laisse le message en attente", async () => {
      link.linked = false;
      await chat.send("Bonjour");
      expect(state().exchange).toMatchObject({ phase: "queued" });
      link.linked = true;
      chat.setAvailability("offline");
      chat.setAvailability("available");
      await flush();
      expect(link.sent).toHaveLength(1);
    });

    it("un assistant trop ancien : CEO indisponible, le message n'est pas enregistré", async () => {
      chat.setAvailability("outdated");
      await chat.send("Bonjour");
      expect(api.callsOf("send")).toHaveLength(0);
      expect(state().sendError).toMatch(/mettez à jour l'assistant/i);
      expect(state().availability).toBe("outdated");
    });
  });

  describe("renvoyer un message resté sans réponse", () => {
    it("après un rechargement, le dernier message de l'utilisateur sans réponse peut être renvoyé", async () => {
      api.seed(
        conversationMessageFixture({ id: "a", seq: 1, author: "ceo", content: "Bonjour" }),
        conversationMessageFixture({ id: "b", seq: 2, content: "Où en est-on ?" }),
      );
      await chat.open();
      expect(state().exchange).toBeNull();
      await chat.retry();
      expect(link.sent[0]).toMatchObject({
        message: "Où en est-on ?",
        history: [{ author: "ceo", text: "Bonjour" }],
      });
    });

    it("rien à renvoyer quand le dernier message est celui du CEO", async () => {
      api.seed(conversationMessageFixture({ id: "a", seq: 1, author: "ceo", content: "Bonjour" }));
      await chat.open();
      await chat.retry();
      expect(link.sent).toHaveLength(0);
    });
  });

  describe("nouvelle conversation", () => {
    it("repart de zéro et arrête la réponse en cours", async () => {
      await chat.send("Bonjour");
      const id = lastRequestId();
      await chat.startNewConversation();
      expect(link.cancelled).toEqual([id]);
      expect(state().messages).toEqual([]);
      expect(state().exchange).toBeNull();
      expect(state().unreadCount).toBe(0);
      reply(id);
      await flush();
      expect(api.callsOf("recordReply")).toHaveLength(0);
    });

    it("garde l'historique et signale l'échec quand le serveur refuse", async () => {
      await chat.send("Bonjour");
      reply(lastRequestId());
      await flush();
      api.failNext("startNew", { kind: "unavailable" });
      await chat.startNewConversation();
      expect(state().messages).toHaveLength(2);
      expect(state().sendError).toMatch(/nouvelle conversation/i);
    });
  });

  describe("propositions de tâche", () => {
    const withProposal = async () => {
      await chat.send("Il faudrait une page FAQ");
      link.emit({
        type: "done",
        requestId: lastRequestId(),
        text: "Je propose.",
        truncated: false,
        proposal: PROPOSAL,
      });
      await flush();
      return state().messages.at(-1) as ConversationMessage;
    };

    it("Créer la tâche : le serveur crée la tâche et la carte devient acceptée", async () => {
      const message = await withProposal();
      expect(created).toEqual([]);
      await chat.accept(message.id);
      expect(api.callsOf("accept")).toEqual([{ messageId: message.id, corrections: undefined }]);
      expect(created).toHaveLength(1);
      expect(state().messages.at(-1)!.proposal?.decision).toMatchObject({
        status: "accepted",
        taskId: "task-created",
      });
      expect(state().proposals[message.id]).toEqual({ busy: false, error: null });
    });

    it("Modifier : les corrections partent avec l'acceptation", async () => {
      const message = await withProposal();
      await chat.accept(message.id, { title: "FAQ complète", agentId: "boris" });
      expect(api.callsOf("accept")).toEqual([
        { messageId: message.id, corrections: { title: "FAQ complète", agentId: "boris" } },
      ]);
    });

    it("l'agent congédié depuis : l'erreur s'affiche et la carte reste en attente", async () => {
      const message = await withProposal();
      api.failNext("accept", {
        kind: "rejected",
        code: "unknown_reference",
        message: "Agent introuvable.",
      });
      await chat.accept(message.id);
      expect(state().proposals[message.id]).toEqual({ busy: false, error: "Agent introuvable." });
      expect(state().messages.at(-1)!.proposal?.decision.status).toBe("pending");
      expect(created).toEqual([]);
    });

    it("un serveur injoignable donne une erreur à réessayer", async () => {
      const message = await withProposal();
      api.failNext("accept", { kind: "unavailable" });
      await chat.accept(message.id);
      expect(state().proposals[message.id]?.error).toMatch(/serveur/i);
    });

    it("Non merci : la carte devient refusée, aucune tâche", async () => {
      const message = await withProposal();
      await chat.decline(message.id);
      expect(state().messages.at(-1)!.proposal?.decision.status).toBe("declined");
      expect(created).toEqual([]);
    });

    it("la carte est occupée pendant l'appel et un second clic n'en lance pas un autre", async () => {
      const message = await withProposal();
      const first = chat.accept(message.id);
      expect(state().proposals[message.id]).toEqual({ busy: true, error: null });
      const second = chat.accept(message.id);
      await Promise.all([first, second]);
      expect(api.callsOf("accept")).toHaveLength(1);
    });
  });

  describe("observation", () => {
    it("prévient les abonnés à chaque changement et se désabonne", async () => {
      let notified = 0;
      const unsubscribe = chat.subscribe(() => (notified += 1));
      await chat.open();
      expect(notified).toBeGreaterThan(0);
      unsubscribe();
      const before = notified;
      chat.close();
      await chat.refreshUnread();
      expect(notified).toBe(before);
    });

    it("start() se désabonne du lien quand on l'arrête", () => {
      expect(link.listenerCount).toBe(1);
      stop();
      expect(link.listenerCount).toBe(0);
    });
  });
});
