import {
  CEO_CHAT_TIMEOUT_MS,
  MAX_CEO_DELTA_LENGTH,
  MAX_CEO_REPLY_LENGTH,
} from "@open-space/shared/domain";
import { describe, expect, it } from "vitest";
import type { CeoChatEvent } from "../domain/ceo/chat/events";
import { MAX_CEO_CHATS_PER_BRIDGE } from "../domain/ceo/chat/ceo-chat-limits";
import { chatRequest, recruitmentContext } from "../testing/ceo-chat-fixtures";
import { FakeCeoChatResponder } from "../testing/fake-ceo-chat-responder";
import { FakeLogger } from "../testing/fake-logger";
import { ManualScheduler } from "../testing/manual-scheduler";
import { CEO_CHAT_ABANDON_GRACE_MS, ChatWithCeo } from "./chat-with-ceo";
import { CeoChatUsageLimitError } from "./ports/ceo-chat-responder";

const proposal = {
  title: "Corriger le bouton",
  officeId: "o1",
  agentId: "a1",
  reason: "Ada connaît le front.",
};
const routine = {
  title: "Rapport du lundi",
  officeId: "o1",
  agentId: "a1",
  schedule: { kind: "weekly", days: [1], time: { hour: 9, minute: 0 } },
  reason: "Ada suit le sujet.",
};
const usage = {
  inputTokens: 1,
  outputTokens: 2,
  cacheReadInputTokens: 0,
  cacheCreationInputTokens: 0,
  costUsd: 0.01,
  durationMs: 5,
  numTurns: 1,
};

function setup() {
  const responder = new FakeCeoChatResponder();
  const scheduler = new ManualScheduler();
  const logger = new FakeLogger();
  const chat = new ChatWithCeo({ responder, scheduler, logger });
  const emitted: CeoChatEvent[] = [];
  const emit = (event: CeoChatEvent) => emitted.push(event);
  /** Démarre une discussion ; `emitted` reçoit tout ce qui est adressé à l'émetteur. */
  const start = (connectionId = "c1", requestId = "m1") =>
    chat.execute(connectionId, chatRequest({ requestId }), emit);
  return { responder, scheduler, logger, chat, emitted, emit, start };
}

/** Laisse passer les micro-tâches en attente (promesses chaînées). */
async function flush(): Promise<void> {
  for (let i = 0; i < 10; i++) await Promise.resolve();
}

describe("ChatWithCeo", () => {
  it("transmet la demande et un signal au répondeur, sans rien émettre avant le premier texte", () => {
    const { responder, start, emitted } = setup();
    void start();
    expect(responder.calls[0]!.request).toEqual(chatRequest());
    expect(responder.calls[0]!.signal.aborted).toBe(false);
    expect(emitted).toEqual([]);
  });

  it("émet les morceaux au fil de l'eau puis ceo.done avec le texte complet et l'usage", async () => {
    const { responder, start, emitted } = setup();
    const done = start();
    const { hooks, resolve } = responder.calls[0]!;
    hooks.onText("Bonjour");
    hooks.onText(" à tous\u0007");
    expect(emitted).toEqual([
      { kind: "CeoChatDelta", requestId: "m1", seq: 0, text: "Bonjour" },
      { kind: "CeoChatDelta", requestId: "m1", seq: 1, text: " à tous[U+0007]" },
    ]);
    resolve({ usage });
    await done;
    expect(emitted[2]).toEqual({
      kind: "CeoChatDone",
      requestId: "m1",
      text: "Bonjour à tous[U+0007]",
      truncated: false,
      usage,
    });
    expect(emitted).toHaveLength(3);
  });

  it("omet l'usage quand le SDK n'en fournit pas", async () => {
    const { responder, start, emitted } = setup();
    const done = start();
    responder.calls[0]!.hooks.onText("Salut");
    responder.calls[0]!.resolve();
    await done;
    expect(emitted.at(-1)).not.toHaveProperty("usage");
    expect(emitted.at(-1)).not.toHaveProperty("proposal");
  });

  it("retire les blancs de fin du texte final (qui reste une extension des morceaux)", async () => {
    const { responder, start, emitted } = setup();
    const done = start();
    responder.calls[0]!.hooks.onText("Fait.\n\n");
    responder.calls[0]!.resolve();
    await done;
    expect(emitted.at(-1)).toMatchObject({ kind: "CeoChatDone", text: "Fait." });
  });

  it("la concaténation des morceaux est un préfixe de done.text, blancs de fin compris", async () => {
    const { responder, start, emitted } = setup();
    const done = start();
    responder.calls[0]!.hooks.onText("Voici \n");
    responder.calls[0]!.hooks.onText("la suite \n\n");
    responder.calls[0]!.resolve();
    await done;
    const streamed = emitted.map((e) => (e.kind === "CeoChatDelta" ? e.text : "")).join("");
    const last = emitted.at(-1);
    const text = last && last.kind === "CeoChatDone" ? last.text : "";
    expect(text).toBe("Voici \nla suite");
    expect(text.startsWith(streamed)).toBe(true);
  });

  it("réponse tronquée : done.text prolonge les morceaux émis", () => {
    const { responder, start, emitted } = setup();
    void start();
    responder.calls[0]!.hooks.onText("a".repeat(MAX_CEO_REPLY_LENGTH - 1) + " ");
    responder.calls[0]!.hooks.onText("bcd");
    const streamed = emitted.map((e) => (e.kind === "CeoChatDelta" ? e.text : "")).join("");
    const last = emitted.at(-1);
    const text = last && last.kind === "CeoChatDone" ? last.text : "";
    expect(text.startsWith(streamed)).toBe(true);
  });

  it("fin coupée par le répondeur (trop de tours) : ceo.done truncated avec le texte et la proposition", async () => {
    const { responder, start, emitted } = setup();
    const done = start();
    responder.calls[0]!.hooks.proposeTask(proposal);
    responder.calls[0]!.hooks.onText("Je propose ceci");
    responder.calls[0]!.resolve({ truncated: true });
    await done;
    expect(emitted.at(-1)).toMatchObject({
      kind: "CeoChatDone",
      text: "Je propose ceci",
      truncated: true,
      proposal,
    });
  });

  it("fin coupée sans aucun texte ni proposition : execution_error", async () => {
    const { responder, start, emitted } = setup();
    const done = start();
    responder.calls[0]!.resolve({ truncated: true });
    await done;
    expect(emitted.at(-1)).toMatchObject({ kind: "CeoChatFailed", reason: "execution_error" });
  });

  it("découpe un long texte en morceaux d'au plus MAX_CEO_DELTA_LENGTH", async () => {
    const { responder, start, emitted } = setup();
    const done = start();
    responder.calls[0]!.hooks.onText("a".repeat(MAX_CEO_DELTA_LENGTH + 10));
    responder.calls[0]!.resolve();
    await done;
    const deltas = emitted.filter((e) => e.kind === "CeoChatDelta");
    expect(deltas.map((d) => (d.kind === "CeoChatDelta" ? d.seq : -1))).toEqual([0, 1]);
  });

  it("propose_task valide : émet ceo.proposal, puis la reprend dans ceo.done (texte vide permis)", async () => {
    const { responder, start, emitted } = setup();
    const done = start();
    const verdict = responder.calls[0]!.hooks.proposeTask(proposal);
    expect(verdict).toEqual({ accepted: true });
    expect(emitted).toEqual([{ kind: "CeoChatProposed", requestId: "m1", proposal }]);
    responder.calls[0]!.resolve();
    await done;
    expect(emitted[1]).toEqual({
      kind: "CeoChatDone",
      requestId: "m1",
      text: "",
      truncated: false,
      proposal,
    });
  });

  it("proposition invalide : refusée au modèle, ni événement ni échec ; il peut corriger", async () => {
    const { responder, start, emitted } = setup();
    const done = start();
    const { hooks } = responder.calls[0]!;
    const verdict = hooks.proposeTask({ ...proposal, agentId: "inconnu" });
    expect(verdict.accepted).toBe(false);
    expect(emitted).toEqual([]);
    expect(hooks.proposeTask(proposal)).toEqual({ accepted: true });
    responder.calls[0]!.resolve();
    await done;
    expect(emitted.map((e) => e.kind)).toEqual(["CeoChatProposed", "CeoChatDone"]);
  });

  it("au plus une proposition par réponse : la seconde est refusée au modèle", async () => {
    const { responder, start, emitted } = setup();
    void start();
    const { hooks } = responder.calls[0]!;
    expect(hooks.proposeTask(proposal).accepted).toBe(true);
    expect(hooks.proposeTask({ ...proposal, title: "Autre" }).accepted).toBe(false);
    expect(emitted.filter((e) => e.kind === "CeoChatProposed")).toHaveLength(1);
  });

  it("propose_routine valide : émet ceo.proposal avec le fuseau du contexte, jamais celui du modèle", () => {
    const { responder, start, emitted } = setup();
    void start();
    const verdict = responder.calls[0]!.hooks.proposeRoutine({
      ...routine,
      timeZone: "Pacific/Auckland",
    });
    expect(verdict).toEqual({ accepted: true });
    expect(emitted).toEqual([
      {
        kind: "CeoChatProposed",
        requestId: "m1",
        proposal: { ...routine, kind: "routine", timeZone: "Europe/Paris" },
      },
    ]);
  });

  it("propose_routine invalide : refusée au modèle, sans événement", () => {
    const { responder, start, emitted } = setup();
    void start();
    const verdict = responder.calls[0]!.hooks.proposeRoutine({ ...routine, agentId: "inconnu" });
    expect(verdict.accepted).toBe(false);
    expect(emitted).toEqual([]);
  });

  it("une seule proposition par réponse, tâche et routine confondues", () => {
    const first = setup();
    void first.start();
    expect(first.responder.calls[0]!.hooks.proposeTask(proposal).accepted).toBe(true);
    expect(first.responder.calls[0]!.hooks.proposeRoutine(routine).accepted).toBe(false);
    const second = setup();
    void second.start();
    expect(second.responder.calls[0]!.hooks.proposeRoutine(routine).accepted).toBe(true);
    expect(second.responder.calls[0]!.hooks.proposeTask(proposal).accepted).toBe(false);
    expect(second.responder.calls[0]!.hooks.proposeRoutine(routine).accepted).toBe(false);
    expect(second.emitted.filter((e) => e.kind === "CeoChatProposed")).toHaveLength(1);
  });

  const recruitment = { profileId: "reviewer", officeId: "o1", reason: "Personne ne relit." };
  const startRecruitment = () => {
    const env = setup();
    void env.chat.execute("c1", chatRequest({ context: recruitmentContext() }), env.emit);
    return { ...env, hooks: env.responder.calls[0]!.hooks };
  };

  it("propose_recruitment valide : émet ceo.proposal", () => {
    const { hooks, emitted } = startRecruitment();
    expect(hooks.proposeRecruitment(recruitment)).toEqual({ accepted: true });
    expect(emitted).toEqual([
      {
        kind: "CeoChatProposed",
        requestId: "m1",
        proposal: { kind: "recruitment", ...recruitment },
      },
    ]);
  });

  it("propose_recruitment invalide : refusée au modèle, sans événement", () => {
    const { hooks, emitted } = startRecruitment();
    expect(hooks.proposeRecruitment({ ...recruitment, officeId: "o2" }).accepted).toBe(false);
    expect(emitted).toEqual([]);
  });

  it("une seule proposition par réponse, recrutement compris", () => {
    const first = startRecruitment();
    expect(first.hooks.proposeRecruitment(recruitment).accepted).toBe(true);
    expect(first.hooks.proposeTask(proposal).accepted).toBe(false);
    expect(first.hooks.proposeRoutine(routine).accepted).toBe(false);
    const second = startRecruitment();
    expect(second.hooks.proposeTask(proposal).accepted).toBe(true);
    expect(second.hooks.proposeRecruitment(recruitment).accepted).toBe(false);
    expect(second.emitted).toHaveLength(1);
  });

  it("valide la proposition contre le contexte de la demande (bureau de l'agent)", () => {
    const { responder, start } = setup();
    void start();
    expect(responder.calls[0]!.hooks.proposeTask({ ...proposal, officeId: "o2" }).accepted).toBe(
      false,
    );
  });

  it("réponse vide sans proposition : execution_error", async () => {
    const { responder, start, emitted } = setup();
    const done = start();
    responder.calls[0]!.hooks.onText("  \n");
    responder.calls[0]!.resolve();
    await done;
    expect(emitted.at(-1)).toMatchObject({
      kind: "CeoChatFailed",
      requestId: "m1",
      reason: "execution_error",
    });
    expect(emitted.some((e) => e.kind === "CeoChatDone")).toBe(false);
  });

  it("réponse trop longue : coupée, truncated, session arrêtée, rien après", async () => {
    const { responder, start, emitted } = setup();
    const done = start();
    const { hooks, signal, resolve, reject } = responder.calls[0]!;
    hooks.onText("w".repeat(MAX_CEO_REPLY_LENGTH + 500));
    expect(signal.aborted).toBe(true);
    const last = emitted.at(-1);
    expect(last).toMatchObject({ kind: "CeoChatDone", truncated: true });
    expect(last && last.kind === "CeoChatDone" ? last.text : "").toBe(
      "w".repeat(MAX_CEO_REPLY_LENGTH),
    );
    const count = emitted.length;
    hooks.onText("suite");
    reject(new Error("abandon"));
    resolve();
    await done;
    expect(emitted).toHaveLength(count);
  });

  it("la proposition déjà émise figure dans une réponse tronquée", () => {
    const { responder, start, emitted } = setup();
    void start();
    responder.calls[0]!.hooks.proposeTask(proposal);
    responder.calls[0]!.hooks.onText("z".repeat(MAX_CEO_REPLY_LENGTH + 1));
    expect(emitted.at(-1)).toMatchObject({ kind: "CeoChatDone", truncated: true, proposal });
  });

  it("erreur du SDK : execution_error au message fixe, cause dans le journal seulement", async () => {
    const { responder, start, emitted, logger } = setup();
    const done = start();
    responder.calls[0]!.reject(new Error("clé sk-secret refusée"));
    await done;
    const failed = emitted.at(-1);
    expect(failed).toMatchObject({ kind: "CeoChatFailed", reason: "execution_error" });
    expect(JSON.stringify(failed)).not.toContain("sk-secret");
    expect(logger.errors).toHaveLength(1);
  });

  it("limite d'utilisation de Claude : usage_limit", async () => {
    const { responder, start, emitted } = setup();
    const done = start();
    responder.calls[0]!.reject(new CeoChatUsageLimitError());
    await done;
    expect(emitted.at(-1)).toMatchObject({ kind: "CeoChatFailed", reason: "usage_limit" });
  });

  it("un échec après du texte n'émet pas ceo.done (réponse partielle jamais enregistrée)", async () => {
    const { responder, start, emitted } = setup();
    const done = start();
    responder.calls[0]!.hooks.onText("début");
    responder.calls[0]!.reject(new Error("boum"));
    await done;
    expect(emitted.map((e) => e.kind)).toEqual(["CeoChatDelta", "CeoChatFailed"]);
  });

  it("délai dépassé : timeout et session arrêtée ; une fin tardive est ignorée", async () => {
    const { responder, scheduler, start, emitted } = setup();
    const done = start();
    expect(scheduler.pendingDelays).toContain(CEO_CHAT_TIMEOUT_MS);
    scheduler.scheduled.find((s) => s.delayMs === CEO_CHAT_TIMEOUT_MS)!.task();
    expect(responder.calls[0]!.signal.aborted).toBe(true);
    await done;
    expect(emitted).toEqual([
      expect.objectContaining({ kind: "CeoChatFailed", reason: "timeout" }),
    ]);
    responder.calls[0]!.hooks.onText("tard");
    responder.calls[0]!.resolve();
    await flush();
    expect(emitted).toHaveLength(1);
  });

  it("annule le délai quand la réponse se termine", async () => {
    const { responder, scheduler, start } = setup();
    const done = start();
    responder.calls[0]!.hooks.onText("ok");
    responder.calls[0]!.resolve();
    await done;
    expect(scheduler.pendingDelays).not.toContain(CEO_CHAT_TIMEOUT_MS);
  });

  describe("annulation", () => {
    it("ceo.chat_cancel d'une demande en cours : cancelled, session arrêtée", async () => {
      const { responder, chat, start, emitted, emit } = setup();
      const done = start();
      responder.calls[0]!.hooks.onText("début");
      chat.cancel("c1", "m1", emit);
      expect(responder.calls[0]!.signal.aborted).toBe(true);
      await done;
      expect(emitted.at(-1)).toMatchObject({
        kind: "CeoChatFailed",
        requestId: "m1",
        reason: "cancelled",
      });
      expect(emitted.filter((e) => e.kind === "CeoChatFailed")).toHaveLength(1);
    });

    it("demande inconnue, terminée ou d'une autre connexion : ignorée", async () => {
      const { responder, chat, start, emitted, emit } = setup();
      const done = start();
      chat.cancel("c1", "autre", emit);
      chat.cancel("c2", "m1", emit);
      expect(emitted).toEqual([]);
      expect(responder.calls[0]!.signal.aborted).toBe(false);
      responder.calls[0]!.hooks.onText("ok");
      responder.calls[0]!.resolve();
      await done;
      const count = emitted.length;
      chat.cancel("c1", "m1", emit);
      expect(emitted).toHaveLength(count);
    });

    it("la demande suivante de la même connexion démarre aussitôt après une annulation", async () => {
      const { responder, chat, start, emit } = setup();
      void start("c1", "m1");
      chat.cancel("c1", "m1", emit);
      const next = start("c1", "m2");
      expect(responder.calls).toHaveLength(2);
      responder.calls[1]!.hooks.onText("ok");
      responder.calls[1]!.resolve();
      await next;
    });
  });

  describe("fermeture de la connexion", () => {
    it("release arrête la session sans rien émettre, même si elle se termine ensuite", async () => {
      const { responder, chat, start, emitted } = setup();
      const done = start();
      responder.calls[0]!.hooks.onText("début");
      const before = emitted.length;
      chat.release("c1");
      expect(responder.calls[0]!.signal.aborted).toBe(true);
      responder.calls[0]!.hooks.onText("suite");
      responder.calls[0]!.resolve({ usage });
      await done;
      expect(emitted).toHaveLength(before);
    });

    it("release d'une autre connexion est sans effet", () => {
      const { responder, chat, start } = setup();
      void start();
      chat.release("c2");
      expect(responder.calls[0]!.signal.aborted).toBe(false);
    });

    it("abort() (arrêt du bridge) arrête toutes les sessions sans rien émettre", async () => {
      const { responder, chat, start, emitted } = setup();
      const a = start("c1", "m1");
      const b = start("c2", "m2");
      chat.abort();
      expect(responder.calls.every((c) => c.signal.aborted)).toBe(true);
      responder.calls.forEach((c) => c.resolve());
      await Promise.all([a, b]);
      expect(emitted).toEqual([]);
    });
  });

  describe("limites", () => {
    it("ceo_busy global : message neutre, sans parler d'onglets", () => {
      const { start, emitted } = setup();
      for (let i = 0; i <= MAX_CEO_CHATS_PER_BRIDGE; i++) void start(`c${i}`, `m${i}`);
      const last = emitted.at(-1);
      expect(last).toMatchObject({ kind: "CeoChatFailed", reason: "ceo_busy" });
      expect(last && last.kind === "CeoChatFailed" ? last.message : "").not.toMatch(/onglet/i);
    });

    it("une seule réponse à la fois par connexion : ceo_busy, sans session", () => {
      const { responder, start, emitted } = setup();
      void start("c1", "m1");
      void start("c1", "m2");
      expect(responder.calls).toHaveLength(1);
      expect(emitted).toEqual([
        expect.objectContaining({ kind: "CeoChatFailed", requestId: "m2", reason: "ceo_busy" }),
      ]);
    });

    it(`au plus ${MAX_CEO_CHATS_PER_BRIDGE} discussions sur le bridge : ceo_busy au-delà`, async () => {
      const { responder, start, emitted } = setup();
      const started: Array<Promise<void>> = [];
      for (let i = 0; i < MAX_CEO_CHATS_PER_BRIDGE; i++) started.push(start(`c${i}`, `m${i}`));
      void start("autre", "mx");
      expect(responder.calls).toHaveLength(MAX_CEO_CHATS_PER_BRIDGE);
      expect(emitted).toEqual([
        expect.objectContaining({ kind: "CeoChatFailed", requestId: "mx", reason: "ceo_busy" }),
      ]);
      // Une place se libère : la suivante passe.
      responder.calls[0]!.hooks.onText("ok");
      responder.calls[0]!.resolve();
      await started[0];
      void start("autre", "my");
      expect(responder.calls).toHaveLength(MAX_CEO_CHATS_PER_BRIDGE + 1);
    });

    it("une session abandonnée garde sa place sur le bridge jusqu'à sa fin réelle", async () => {
      const { responder, chat, start, emit, emitted } = setup();
      void start("c1", "m1");
      chat.cancel("c1", "m1", emit);
      void start("c2", "m2");
      void start("c3", "m3");
      expect(responder.calls).toHaveLength(2);
      expect(emitted.at(-1)).toMatchObject({ requestId: "m3", reason: "ceo_busy" });
      responder.calls[0]!.resolve();
      await flush();
      void start("c3", "m4");
      expect(responder.calls).toHaveLength(3);
    });

    it("une session abandonnée qui ne se termine jamais libère sa place après un délai de grâce", async () => {
      const { responder, scheduler, chat, start, emit } = setup();
      void start("c1", "m1");
      chat.cancel("c1", "m1", emit);
      void start("c2", "m2");
      expect(scheduler.pendingDelays).toContain(CEO_CHAT_ABANDON_GRACE_MS);
      scheduler.scheduled.find((s) => s.delayMs === CEO_CHAT_ABANDON_GRACE_MS)!.task();
      void start("c3", "m3");
      expect(responder.calls).toHaveLength(3);
    });

    it("activeCount compte les sessions réellement en cours", async () => {
      const { responder, chat, start } = setup();
      expect(chat.activeCount).toBe(0);
      const done = start();
      expect(chat.activeCount).toBe(1);
      responder.calls[0]!.hooks.onText("ok");
      responder.calls[0]!.resolve();
      await done;
      expect(chat.activeCount).toBe(0);
    });
  });

  it("reject : ceo.chat_failed invalid_request, sans session", () => {
    const { responder, chat, emitted, emit } = setup();
    chat.reject("m9", "message vide", emit);
    expect(responder.calls).toHaveLength(0);
    expect(emitted).toEqual([
      {
        kind: "CeoChatFailed",
        requestId: "m9",
        reason: "invalid_request",
        message: "message vide",
      },
    ]);
  });

  it("un répondeur qui lève de façon synchrone donne execution_error", async () => {
    const { chat, emitted, emit, logger } = setup();
    const throwing = new ChatWithCeo({
      responder: {
        respond: () => {
          throw new Error("boum");
        },
      },
      scheduler: new ManualScheduler(),
      logger,
    });
    await throwing.execute("c1", chatRequest(), emit);
    expect(emitted).toEqual([
      expect.objectContaining({ kind: "CeoChatFailed", reason: "execution_error" }),
    ]);
    expect(chat.activeCount).toBe(0);
  });
});
