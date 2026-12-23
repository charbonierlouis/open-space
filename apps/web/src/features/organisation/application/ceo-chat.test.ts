import {
  CEO_CHAT_TIMEOUT_MS,
  type CeoProposal,
  type CeoTaskProposal,
} from "@open-space/shared/domain";
import { beforeEach, describe, expect, it } from "vitest";
import { FakeCeoChatLink } from "../../../testing/fake-ceo-chat-link";
import { FakeClock } from "../../../testing/fake-clock";
import { FakeConversationApi } from "../../../testing/fake-conversation-api";
import { FakeExchangeLock } from "../../../testing/fake-exchange-lock";
import { FakeExchangeMemory } from "../../../testing/fake-exchange-memory";
import { ManualScheduler } from "../../../testing/manual-scheduler";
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

/** Le dernier message est celui de l'utilisateur et aucun échange n'est en cours : « Renvoyer » est offert. */
const needsResendInTab = (tab: CeoChat): boolean =>
  tab.getState().exchange === null && tab.getState().messages.at(-1)?.author === "user";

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
  let hires: number;
  let stop: () => void;
  let routineFailure = false;
  let lock: FakeExchangeLock;
  let memory: FakeExchangeMemory;
  let scheduler: ManualScheduler;
  /** Marge locale au-delà du délai du bridge avant de renoncer (le bridge répond en général lui-même). */
  const LOCAL_TIMEOUT_MS = CEO_CHAT_TIMEOUT_MS + 10_000;

  /** Un onglet : sa propre discussion et son propre lien, mais le même serveur et le même verrou. */
  const openTab = (tabLink: FakeCeoChatLink) => {
    const tab = new CeoChat({
      conversation: api,
      organisation: org,
      routines: { list: async () => ok([]) },
      link: tabLink,
      lock,
      memory,
      scheduler,
      ids: new SequentialIdGenerator("tab"),
      clock: new FakeClock(5_000),
      timeZone: () => "Europe/Paris",
    });
    tab.setAvailability("available");
    tab.start();
    return tab;
  };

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
    hires = 0;
    routineFailure = false;
    lock = new FakeExchangeLock();
    memory = new FakeExchangeMemory();
    scheduler = new ManualScheduler();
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
      lock,
      memory,
      scheduler,
      ids: new SequentialIdGenerator("req"),
      clock: new FakeClock(5_000),
      timeZone: () => "Europe/Paris",
      onTaskCreated: (task) => created.push(task),
      onAgentHired: () => (hires += 1),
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
    it("quand un autre onglet répond déjà, « Renvoyer » est refusé proprement, puis possible une fois le verrou rendu", async () => {
      api.seed(
        conversationMessageFixture({ id: "a", seq: 1, author: "ceo", content: "Bonjour" }),
        conversationMessageFixture({ id: "b", seq: 2, content: "Où en est-on ?" }),
      );
      lock.held.add("conv-1"); // un autre onglet répond déjà à ce message
      await chat.open();
      expect(state().exchange).toBeNull();
      await chat.retry();
      expect(link.sent).toHaveLength(0);
      expect(state().exchange).toBeNull();
      expect(state().sendError).toBe("Un autre onglet attend déjà la réponse du CEO.");
      lock.held.delete("conv-1");
      await chat.retry();
      expect(link.sent[0]).toMatchObject({
        message: "Où en est-on ?",
        history: [{ author: "ceo", text: "Bonjour" }],
      });
      expect(state().sendError).toBeNull();
      expect(lock.held.has("conv-1")).toBe(true);
    });

    it("« Renvoyer » après un échec garde le verrou le temps de l'échange, et est refusé si un autre onglet le tient", async () => {
      await chat.send("Bonjour");
      link.emit({ type: "failed", requestId: lastRequestId(), reason: "timeout", message: "" });
      lock.held.add("conv-1");
      await chat.retry();
      expect(link.sent).toHaveLength(1);
      expect(state().exchange).toMatchObject({ phase: "failed", reason: "timeout" });
      expect(state().sendError).toBe("Un autre onglet attend déjà la réponse du CEO.");
      lock.held.delete("conv-1");
      await chat.retry();
      expect(link.sent).toHaveLength(2);
      expect(lock.held.has("conv-1")).toBe(true);
    });

    it("« Renvoyer » est refusé tant qu'un autre onglet répond : pas de double envoi, pas de double paiement", async () => {
      api.seed(conversationMessageFixture({ id: "b", seq: 1, content: "Où en est-on ?" }));
      const otherLink = new FakeCeoChatLink();
      const other = openTab(otherLink);
      await other.open();
      expect(otherLink.sent).toHaveLength(1);
      await chat.open();
      await chat.retry();
      expect(link.sent).toHaveLength(0);
    });

    it("envoyer un message est refusé quand un autre onglet attend déjà la réponse (rien n'est enregistré ni envoyé)", async () => {
      api.seed(conversationMessageFixture({ id: "a", seq: 1, author: "ceo", content: "Bonjour" }));
      await chat.open();
      lock.held.add("conv-1");
      expect(await chat.send("Encore une question")).toBe(false);
      expect(api.callsOf("send")).toHaveLength(0);
      expect(link.sent).toHaveLength(0);
      expect(state().sendError).toBe("Un autre onglet attend déjà la réponse du CEO.");
    });

    it("« Renvoyer » après un enregistrement raté redemande l'enregistrement, pas la réponse au CEO", async () => {
      await chat.send("Bonjour");
      const id = lastRequestId();
      api.failNext("recordReply", { kind: "unavailable" });
      reply(id, "Voici la réponse.");
      await flush();
      expect(state().exchange).toMatchObject({ phase: "failed", reason: "not_saved" });
      await chat.retry();
      await flush();
      expect(link.sent).toHaveLength(1);
      const recorded = api.callsOf("recordReply") as { requestId: string; content: string }[];
      expect(recorded).toHaveLength(2);
      expect(recorded[1]).toMatchObject({ requestId: id, content: "Voici la réponse." });
      expect(state().exchange).toBeNull();
      expect(state().messages.at(-1)).toMatchObject({
        author: "ceo",
        content: "Voici la réponse.",
      });
    });

    it("rien à renvoyer quand le dernier message est celui du CEO", async () => {
      api.seed(conversationMessageFixture({ id: "a", seq: 1, author: "ceo", content: "Bonjour" }));
      await chat.open();
      await chat.retry();
      expect(link.sent).toHaveLength(0);
    });
  });

  describe("message resté sans réponse après un rechargement", () => {
    const pending = () =>
      api.seed(
        conversationMessageFixture({ id: "a", seq: 1, author: "ceo", content: "Bonjour" }),
        conversationMessageFixture({ id: "b", seq: 2, content: "Où en est-on ?" }),
      );

    it("à l'ouverture, le message est envoyé tout de suite quand l'ordinateur est relié", async () => {
      pending();
      await chat.open();
      expect(link.sent).toHaveLength(1);
      expect(link.sent[0]).toMatchObject({
        message: "Où en est-on ?",
        history: [{ author: "ceo", text: "Bonjour" }],
      });
      expect(state().exchange).toMatchObject({ phase: "writing", messageId: "b" });
      expect(api.callsOf("send")).toHaveLength(0);
    });

    it("ordinateur non relié : il passe en attente et part dès que l'ordinateur est relié", async () => {
      chat.setAvailability("offline");
      pending();
      await chat.open();
      expect(state().exchange).toMatchObject({ phase: "queued", messageId: "b" });
      expect(link.sent).toHaveLength(0);
      chat.setAvailability("available");
      await flush();
      expect(link.sent).toHaveLength(1);
      expect(state().exchange).toMatchObject({ phase: "writing" });
    });

    it("rien à envoyer quand le dernier message est celui du CEO, ou quand l'assistant est trop ancien", async () => {
      api.seed(conversationMessageFixture({ id: "a", seq: 1, author: "ceo", content: "Bonjour" }));
      await chat.open();
      expect(link.sent).toHaveLength(0);
      expect(state().exchange).toBeNull();
      api.seed(conversationMessageFixture({ id: "b", seq: 2, content: "Et ensuite ?" }));
      chat.setAvailability("outdated");
      await chat.open();
      expect(link.sent).toHaveLength(0);
      expect(state().exchange).toBeNull();
    });

    it("un échec déjà affiché n'est pas renvoyé tout seul à la réouverture", async () => {
      await chat.send("Bonjour");
      link.emit({ type: "failed", requestId: lastRequestId(), reason: "timeout", message: "" });
      chat.close();
      await chat.open();
      expect(link.sent).toHaveLength(1);
      expect(state().exchange).toMatchObject({ phase: "failed", reason: "timeout" });
    });

    it("une réponse arrêtée par l'utilisateur n'est pas renvoyée à la réouverture", async () => {
      await chat.send("Bonjour");
      chat.cancel();
      chat.close();
      await chat.open();
      expect(link.sent).toHaveLength(1);
      expect(state().exchange).toBeNull();
    });

    it("une réponse arrêtée n'est pas renvoyée après un rechargement (nouvelle instance, même navigateur)", async () => {
      await chat.send("Bonjour");
      chat.cancel();
      const otherLink = new FakeCeoChatLink();
      const reloaded = openTab(otherLink);
      await reloaded.open();
      expect(otherLink.sent).toHaveLength(0);
      expect(reloaded.getState().exchange).toBeNull();
      expect(needsResendInTab(reloaded)).toBe(true);
    });

    it.each(["timeout", "execution_error", "usage_limit"] as const)(
      "un échec (%s) dans un onglet n'est pas renvoyé tout seul par un autre onglet",
      async (reason) => {
        await chat.send("Bonjour");
        link.emit({ type: "failed", requestId: lastRequestId(), reason, message: "" });
        const otherLink = new FakeCeoChatLink();
        const other = openTab(otherLink);
        await other.open();
        expect(otherLink.sent).toHaveLength(0);
        expect(needsResendInTab(other)).toBe(true);
      },
    );

    it("un enregistrement raté dans un onglet n'est pas renvoyé tout seul par un autre onglet", async () => {
      await chat.send("Bonjour");
      api.failNext("recordReply", { kind: "unavailable" });
      reply(lastRequestId());
      await flush();
      const otherLink = new FakeCeoChatLink();
      const other = openTab(otherLink);
      await other.open();
      expect(otherLink.sent).toHaveLength(0);
    });

    it("un envoi annulé pendant l'attente n'est pas repris par un autre onglet", async () => {
      chat.setAvailability("offline");
      await chat.send("Bonjour");
      chat.cancel();
      const otherLink = new FakeCeoChatLink();
      const other = openTab(otherLink);
      await other.open();
      expect(otherLink.sent).toHaveLength(0);
    });

    it("un échange simplement interrompu (onglet fermé) reprend au rechargement", async () => {
      await chat.send("Bonjour");
      lock.held.clear(); // l'onglet a disparu : le navigateur rend son verrou
      const otherLink = new FakeCeoChatLink();
      const reloaded = openTab(otherLink);
      await reloaded.open();
      expect(otherLink.sent).toHaveLength(1);
    });

    it("rafraîchir le badge (fenêtre fermée) n'envoie rien", async () => {
      pending();
      await chat.refreshUnread();
      expect(link.sent).toHaveLength(0);
      expect(state().exchange).toBeNull();
    });

    it("deux onglets ouverts : un seul envoie, l'autre propose de renvoyer", async () => {
      pending();
      const otherLink = new FakeCeoChatLink();
      const other = openTab(otherLink);
      await chat.open();
      await other.open();
      expect(link.sent).toHaveLength(1);
      expect(otherLink.sent).toHaveLength(0);
      expect(other.getState().exchange).toBeNull();
      expect(needsResendInTab(other)).toBe(true);
    });

    it("un message tapé dans un onglet n'est pas renvoyé par un second onglet qui s'ouvre", async () => {
      await chat.open();
      await chat.send("Bonjour");
      const otherLink = new FakeCeoChatLink();
      const other = openTab(otherLink);
      await other.open();
      expect(otherLink.sent).toHaveLength(0);
    });

    it("le verrou est rendu à la fin de l'échange (réponse, échec ou arrêt)", async () => {
      await chat.send("Un");
      expect(lock.held.size).toBe(1);
      reply(lastRequestId());
      await flush();
      expect(lock.held.size).toBe(0);
      await chat.send("Deux");
      link.emit({ type: "failed", requestId: lastRequestId(), reason: "timeout", message: "" });
      expect(lock.held.size).toBe(0);
      await chat.send("Trois");
      chat.cancel();
      expect(lock.held.size).toBe(0);
    });
  });

  describe("délai local et arrêt", () => {
    it("sans réponse du bridge, l'échange échoue en timeout après le délai plus une marge, et peut être renvoyé", async () => {
      await chat.send("Bonjour");
      const id = lastRequestId();
      scheduler.advance(LOCAL_TIMEOUT_MS - 1);
      expect(state().exchange).toMatchObject({ phase: "writing" });
      scheduler.advance(1);
      expect(state().exchange).toMatchObject({
        phase: "failed",
        reason: "timeout",
        canRetry: true,
      });
      expect(link.cancelled).toEqual([id]);
      reply(id, "Trop tard");
      await flush();
      expect(api.callsOf("recordReply")).toHaveLength(0);
      await chat.retry();
      expect(link.sent).toHaveLength(2);
    });

    it("une réponse reçue à temps désarme le délai", async () => {
      await chat.send("Bonjour");
      reply(lastRequestId());
      await flush();
      scheduler.advance(LOCAL_TIMEOUT_MS * 2);
      expect(state().exchange).toBeNull();
      expect(state().messages.at(-1)).toMatchObject({ author: "ceo" });
    });

    it("le délai attend aussi la fin de l'enregistrement : il ne coupe pas une réponse reçue", async () => {
      await chat.send("Bonjour");
      api.failNext("recordReply", { kind: "unavailable" });
      reply(lastRequestId());
      scheduler.advance(LOCAL_TIMEOUT_MS * 2);
      await flush();
      expect(state().exchange).toMatchObject({ phase: "failed", reason: "not_saved" });
    });

    it("Arrêter rend toujours la main tout de suite, même sans accusé du bridge", async () => {
      await chat.send("Bonjour");
      const id = lastRequestId();
      chat.cancel();
      expect(link.cancelled).toEqual([id]);
      expect(state().exchange).toBeNull();
      reply(id, "Trop tard");
      await flush();
      expect(api.callsOf("recordReply")).toHaveLength(0);
      expect(state().messages.map((m) => m.author)).toEqual(["user"]);
    });

    it("Arrêter rend aussi la main quand le lien est perdu", async () => {
      await chat.send("Bonjour");
      link.linked = false;
      chat.cancel();
      expect(state().exchange).toBeNull();
    });
  });

  describe("fenêtre réduite, fusion au chargement et drapeaux de troncature", () => {
    it("fenêtre réduite : la réponse n'est pas lue ; rouverte, elle l'est", async () => {
      await chat.open();
      await chat.send("Bonjour");
      chat.setMinimized(true);
      reply(lastRequestId());
      await flush();
      expect(state().unreadCount).toBe(1);
      expect(api.callsOf("markRead")).toHaveLength(0);
      chat.setMinimized(false);
      await flush();
      expect(state().unreadCount).toBe(0);
      expect(api.callsOf("markRead")).toHaveLength(1);
    });

    it("une réponse enregistrée pendant le chargement de l'historique ne disparaît pas (fusion par id)", async () => {
      await chat.send("Bonjour");
      reply(lastRequestId(), "Salut !");
      await flush();
      const [user] = api.messages;
      api.messages = [user!]; // la page lue par le serveur date d'avant la réponse
      await chat.open();
      expect(state().messages.map((m) => m.author)).toEqual(["user", "ceo"]);
    });

    it("les tâches tronquées côté serveur sont signalées au CEO", async () => {
      org.tasksTruncated = true;
      await chat.send("Bonjour");
      expect(link.sent[0]!.context.tasksTruncated).toBe(true);
    });

    it("des routines illisibles sont signalées comme tronquées, pas comme « aucune routine »", async () => {
      routineFailure = true;
      await chat.send("Bonjour");
      expect(link.sent[0]!.context).toMatchObject({ routines: [], routinesTruncated: true });
    });

    it("des routines lisibles ne sont pas tronquées", async () => {
      await chat.send("Bonjour");
      expect(link.sent[0]!.context).toMatchObject({
        tasksTruncated: false,
        routinesTruncated: false,
      });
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

    it("Non merci : la carte est occupée par un refus, pas par une création", async () => {
      const message = await withProposal();
      const declined = chat.decline(message.id);
      expect(state().proposals[message.id]).toEqual({ busy: true, declining: true, error: null });
      await declined;
      expect(state().proposals[message.id]).toEqual({ busy: false, error: null });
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

  describe("propositions de recrutement et de routine", () => {
    const propose = async (proposal: CeoProposal) => {
      await chat.send("Il manque quelqu'un ?");
      link.emit({
        type: "done",
        requestId: lastRequestId(),
        text: "Je propose.",
        truncated: false,
        proposal,
      });
      await flush();
      return state().messages.at(-1) as ConversationMessage;
    };
    const RECRUITMENT = {
      kind: "recruitment",
      profileId: "reviewer",
      officeId: "studio",
      reason: "Personne ne relit.",
    } as const;

    it("accepter un recrutement : la carte est acceptée et l'équipe est relue, sans tâche", async () => {
      const message = await propose(RECRUITMENT);
      expect(hires).toBe(0);
      await chat.accept(message.id);
      expect(state().messages.at(-1)!.proposal?.decision).toMatchObject({
        status: "accepted",
        agentName: "Rose",
      });
      expect(state().proposals[message.id]).toEqual({ busy: false, error: null });
      expect(hires).toBe(1);
      expect(created).toEqual([]);
    });

    it("bureau devenu plein : l'explication s'affiche, la carte reste en attente", async () => {
      const message = await propose(RECRUITMENT);
      const full = "Le bureau n'a plus de place libre.";
      api.failNext("accept", { kind: "rejected", code: "office_full", message: full });
      await chat.accept(message.id);
      expect(state().proposals[message.id]).toEqual({ busy: false, error: full });
      expect(state().messages.at(-1)!.proposal?.decision.status).toBe("pending");
      expect(hires).toBe(0);
    });

    it("refuser un recrutement : la carte est refusée, l'équipe n'est pas relue", async () => {
      const message = await propose(RECRUITMENT);
      await chat.decline(message.id);
      expect(state().messages.at(-1)!.proposal?.decision.status).toBe("declined");
      expect(hires).toBe(0);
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
