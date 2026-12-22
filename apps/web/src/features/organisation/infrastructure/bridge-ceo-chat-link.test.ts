import {
  MAX_CEO_CHAT_COMMAND_BYTES,
  MAX_CEO_DELTA_LENGTH,
  MAX_CEO_PROPOSAL_DESCRIPTION_LENGTH,
  MAX_CEO_PROPOSAL_TITLE_LENGTH,
  MAX_CEO_REASON_LENGTH,
  MAX_CEO_REPLY_LENGTH,
} from "@open-space/shared/domain";
import { describe, expect, it } from "vitest";
import type { CeoChatNotice } from "../application/ceo-chat-link";
import type { ChatRequest } from "../domain/ceo-chat";
import { BridgeCeoChatLink, chatCommandBytes, toChatNotice } from "./bridge-ceo-chat-link";
import type { ChannelLike, ChannelMessage } from "./bridge-task-execution-link";

type Signal =
  { type: "message"; message: ChannelMessage; replayed?: boolean } | { type: "unlinked" };

class FakeChannel implements ChannelLike {
  readonly posted: ChannelMessage[] = [];
  open = true;
  readonly listeners = new Set<(signal: Signal) => void>();
  subscribe(listener: (signal: Signal) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
  post(message: ChannelMessage): boolean {
    if (!this.open) return false;
    this.posted.push(message);
    return true;
  }
  receive(message: ChannelMessage, replayed = false): void {
    for (const l of [...this.listeners])
      l({ type: "message", message, ...(replayed && { replayed }) });
  }
  unlink(): void {
    for (const l of [...this.listeners]) l({ type: "unlinked" });
  }
}

const PROPOSAL = {
  title: "Page FAQ",
  description: "Rédiger la FAQ.",
  officeId: "studio",
  agentId: "camille",
  reason: "Camille connaît le site.",
};

describe("toChatNotice (couche anti-corruption des événements de la discussion)", () => {
  it("lit ceo.delta", () => {
    expect(toChatNotice({ type: "ceo.delta", requestId: "r1", seq: 0, text: "Bon" })).toEqual({
      type: "delta",
      requestId: "r1",
      seq: 0,
      text: "Bon",
    });
  });

  it("refuse un delta sans requestId lisible, au seq invalide ou au texte trop long", () => {
    const valid = { type: "ceo.delta", requestId: "r1", seq: 0, text: "x" };
    expect(toChatNotice({ ...valid, requestId: "a b" })).toBeNull();
    expect(toChatNotice({ ...valid, requestId: 3 })).toBeNull();
    for (const seq of [-1, 1.5, "0", null]) expect(toChatNotice({ ...valid, seq })).toBeNull();
    expect(toChatNotice({ ...valid, text: 3 })).toBeNull();
    expect(toChatNotice({ ...valid, text: "x".repeat(MAX_CEO_DELTA_LENGTH + 1) })).toBeNull();
    expect(toChatNotice({ ...valid, text: "x".repeat(MAX_CEO_DELTA_LENGTH) })).not.toBeNull();
  });

  it("lit une proposition : textes rognés, description vide retirée", () => {
    expect(
      toChatNotice({
        type: "ceo.proposal",
        requestId: "r1",
        proposal: { ...PROPOSAL, title: "  Page FAQ ", description: "   " },
      }),
    ).toEqual({
      type: "proposal",
      requestId: "r1",
      proposal: {
        title: "Page FAQ",
        officeId: "studio",
        agentId: "camille",
        reason: PROPOSAL.reason,
      },
    });
  });

  it("refuse une proposition hors forme ou hors bornes", () => {
    const wrap = (proposal: unknown) =>
      toChatNotice({ type: "ceo.proposal", requestId: "r", proposal });
    expect(wrap(null)).toBeNull();
    expect(wrap("x")).toBeNull();
    expect(wrap({ ...PROPOSAL, title: " " })).toBeNull();
    expect(wrap({ ...PROPOSAL, title: "t".repeat(MAX_CEO_PROPOSAL_TITLE_LENGTH + 1) })).toBeNull();
    expect(wrap({ ...PROPOSAL, reason: "" })).toBeNull();
    expect(wrap({ ...PROPOSAL, reason: "r".repeat(MAX_CEO_REASON_LENGTH + 1) })).toBeNull();
    expect(
      wrap({ ...PROPOSAL, description: "d".repeat(MAX_CEO_PROPOSAL_DESCRIPTION_LENGTH + 1) }),
    ).toBeNull();
    expect(wrap({ ...PROPOSAL, description: 3 })).toBeNull();
    expect(wrap({ ...PROPOSAL, officeId: "" })).toBeNull();
    expect(wrap({ ...PROPOSAL, agentId: 4 })).toBeNull();
    expect(wrap({ ...PROPOSAL, agentId: "a".repeat(201) })).toBeNull();
  });

  it("lit ceo.done avec ou sans proposition", () => {
    expect(
      toChatNotice({
        type: "ceo.done",
        requestId: "r1",
        text: " Tout va bien. ",
        truncated: false,
      }),
    ).toEqual({
      type: "done",
      requestId: "r1",
      text: "Tout va bien.",
      truncated: false,
      proposal: null,
    });
    expect(
      toChatNotice({
        type: "ceo.done",
        requestId: "r1",
        text: "Je propose.",
        truncated: true,
        proposal: PROPOSAL,
      }),
    ).toMatchObject({ type: "done", truncated: true, proposal: PROPOSAL });
  });

  it("un ceo.done sans texte mais avec une proposition est accepté (la carte seule)", () => {
    expect(
      toChatNotice({
        type: "ceo.done",
        requestId: "r1",
        text: "",
        truncated: false,
        proposal: PROPOSAL,
      }),
    ).toMatchObject({ type: "done", requestId: "r1", text: "", proposal: PROPOSAL });
    expect(
      toChatNotice({
        type: "ceo.done",
        requestId: "r1",
        text: "  ",
        truncated: false,
        proposal: PROPOSAL,
      }),
    ).toMatchObject({ type: "done", text: "", proposal: PROPOSAL });
  });

  it("un ceo.done sans texte ni proposition, ou sans texte et à la proposition invalide, reste refusé", () => {
    const done = { type: "ceo.done", requestId: "r1", truncated: false };
    for (const bad of [
      { ...done, text: "" },
      { ...done, text: "", proposal: null },
      { ...done, text: "", proposal: { ...PROPOSAL, agentId: "" } },
    ]) {
      expect(toChatNotice(bad)).toMatchObject({ type: "failed", reason: "execution_error" });
    }
  });

  it("un ceo.done au texte vide, trop long ou à la proposition invalide est refusé comme un échec lisible", () => {
    const done = { type: "ceo.done", requestId: "r1", text: "ok", truncated: false };
    for (const bad of [
      { ...done, text: 12 },
      { ...done, text: "x".repeat(MAX_CEO_REPLY_LENGTH + 1) },
      { ...done, truncated: "oui" },
      { ...done, proposal: { ...PROPOSAL, agentId: "" } },
    ]) {
      expect(toChatNotice(bad)).toEqual({
        type: "failed",
        requestId: "r1",
        reason: "execution_error",
        message: "Réponse du CEO illisible.",
      });
    }
    expect(toChatNotice({ ...done, requestId: "" })).toBeNull();
  });

  it("lit ceo.chat_failed ; une raison inconnue devient execution_error, le message est borné", () => {
    expect(
      toChatNotice({
        type: "ceo.chat_failed",
        requestId: "r1",
        reason: "timeout",
        message: "Trop long",
      }),
    ).toEqual({ type: "failed", requestId: "r1", reason: "timeout", message: "Trop long" });
    expect(
      toChatNotice({
        type: "ceo.chat_failed",
        requestId: "r1",
        reason: "inventée",
        message: "m".repeat(900),
      }),
    ).toMatchObject({ reason: "execution_error", message: "m".repeat(500) });
    expect(
      toChatNotice({ type: "ceo.chat_failed", requestId: "r1", reason: "ceo_busy" }),
    ).toMatchObject({
      reason: "ceo_busy",
      message: "",
    });
  });

  it("ignore les messages d'un autre contexte", () => {
    expect(toChatNotice({ type: "ceo.thinking", requestId: "r", taskId: "t" })).toBeNull();
    expect(toChatNotice({ type: "task.started" })).toBeNull();
  });
});

const ROUTINE = {
  kind: "routine",
  title: "Rapport hebdomadaire",
  description: "Résumer les ventes.",
  officeId: "studio",
  agentId: "camille",
  schedule: { kind: "weekly", days: [1, 3], time: { hour: 9, minute: 0 } },
  timeZone: "Europe/Paris",
  reason: "Camille suit les ventes.",
};

describe("toChatNotice : proposition de routine (#223)", () => {
  const wrap = (proposal: unknown) =>
    toChatNotice({ type: "ceo.proposal", requestId: "r", proposal });

  it("lit une routine : textes rognés, description vide retirée, planning conservé", () => {
    expect(wrap({ ...ROUTINE, title: "  Rapport ", description: "  " })).toEqual({
      type: "proposal",
      requestId: "r",
      proposal: {
        kind: "routine",
        title: "Rapport",
        officeId: "studio",
        agentId: "camille",
        schedule: ROUTINE.schedule,
        timeZone: "Europe/Paris",
        reason: ROUTINE.reason,
      },
    });
  });

  it("lit une routine portée par ceo.done, texte vide compris (la carte seule)", () => {
    expect(
      toChatNotice({
        type: "ceo.done",
        requestId: "r",
        text: "",
        truncated: false,
        proposal: ROUTINE,
      }),
    ).toMatchObject({
      type: "done",
      text: "",
      proposal: { kind: "routine", title: ROUTINE.title },
    });
  });

  it("refuse un planning hors forme ou hors bornes, un fuseau illisible ou une sorte inconnue", () => {
    const time = { hour: 9, minute: 0 };
    const bad: unknown[] = [
      { ...ROUTINE, schedule: undefined },
      { ...ROUTINE, schedule: { kind: "cron", expression: "0 9 * * 1" } },
      { ...ROUTINE, schedule: { kind: "once", at: 1 } },
      { ...ROUTINE, schedule: { kind: "daily", time: { hour: 24, minute: 0 } } },
      { ...ROUTINE, schedule: { kind: "daily", time: { hour: 9, minute: 60 } } },
      { ...ROUTINE, schedule: { kind: "daily", time: { hour: 9.5, minute: 0 } } },
      { ...ROUTINE, schedule: { kind: "daily" } },
      { ...ROUTINE, schedule: { kind: "weekly", days: [], time } },
      { ...ROUTINE, schedule: { kind: "weekly", days: [7], time } },
      { ...ROUTINE, schedule: { kind: "weekly", days: [0, 1, 2, 3, 4, 5, 6, 0], time } },
      { ...ROUTINE, schedule: { kind: "monthly", dayOfMonth: 0, time } },
      { ...ROUTINE, schedule: { kind: "monthly", dayOfMonth: 32, time } },
      { ...ROUTINE, timeZone: "" },
      { ...ROUTINE, timeZone: undefined },
      { ...ROUTINE, agentId: "" },
      { ...ROUTINE, reason: "   " },
      { ...ROUTINE, kind: "workflow" },
    ];
    for (const proposal of bad) expect(wrap(proposal)).toBeNull();
  });

  it("une routine invalide portée par ceo.done devient un échec lisible", () => {
    expect(
      toChatNotice({
        type: "ceo.done",
        requestId: "r",
        text: "Voilà",
        truncated: false,
        proposal: { ...ROUTINE, schedule: { kind: "daily" } },
      }),
    ).toMatchObject({ type: "failed", reason: "execution_error" });
  });
});

describe("BridgeCeoChatLink", () => {
  const request: ChatRequest = {
    requestId: "r1",
    message: "Bonjour",
    history: [],
    summary: "",
    model: "",
    context: {
      now: 1,
      timeZone: "UTC",
      offices: [],
      team: [],
      tasks: [],
      tasksTruncated: false,
      routines: [],
      routinesTruncated: false,
    },
  };

  const setup = () => {
    const channel = new FakeChannel();
    const link = new BridgeCeoChatLink(channel);
    const notices: CeoChatNotice[] = [];
    link.subscribe((notice) => notices.push(notice));
    return { channel, link, notices };
  };
  const delta = (requestId: string, seq: number, text = "x") => ({
    type: "ceo.delta",
    requestId,
    seq,
    text,
  });

  describe("trace d'une routine dans l'historique (kind), selon la version négociée", () => {
    const withRoutineTrace: ChatRequest = {
      ...request,
      history: [
        {
          author: "ceo",
          text: "",
          proposal: { title: "Rapport", agentId: "camille", outcome: "pending", kind: "routine" },
        },
        {
          author: "ceo",
          text: "",
          proposal: { title: "FAQ", agentId: "camille", outcome: "declined" },
        },
      ],
    };
    const sentHistory = (version: number | null) => {
      const channel = new FakeChannel();
      const link = new BridgeCeoChatLink(channel, () => version);
      link.send(withRoutineTrace);
      return (channel.posted[0] as unknown as ChatRequest).history;
    };

    it("v26 : kind est transmis", () => {
      expect(sentHistory(30)[0]?.proposal).toEqual({
        title: "Rapport",
        agentId: "camille",
        outcome: "pending",
        kind: "routine",
      });
    });

    it("bridge v25 ou version inconnue : kind est retiré (un bridge v25 refuserait la clé), le reste est intact", () => {
      for (const version of [29, 17, null]) {
        const history = sentHistory(version);
        expect(history[0]).toEqual({
          author: "ceo",
          text: "",
          proposal: { title: "Rapport", agentId: "camille", outcome: "pending" },
        });
        expect(history[1]).toEqual(withRoutineTrace.history[1]);
      }
    });
  });

  it("envoie ceo.message tel quel, et ceo.chat_cancel avec le requestId", () => {
    const { channel, link } = setup();
    expect(link.send(request)).toBe(true);
    expect(channel.posted[0]).toEqual({ type: "ceo.message", ...request });
    expect(link.cancel("r1")).toBe(true);
    expect(channel.posted[1]).toEqual({ type: "ceo.chat_cancel", requestId: "r1" });
  });

  it("mesure la commande ceo.message en octets UTF-8 : un « é » en pèse deux, le type compte", () => {
    const bytes = chatCommandBytes(request);
    expect(bytes).toBe(
      new TextEncoder().encode(JSON.stringify({ type: "ceo.message", ...request })).length,
    );
    expect(chatCommandBytes({ ...request, message: "é" })).toBe(
      chatCommandBytes({ ...request, message: "e" }) + 1,
    );
  });

  it("fits : la requête tient jusqu'à MAX_CEO_CHAT_COMMAND_BYTES (768 Kio), pas un octet de plus", () => {
    const { link } = setup();
    expect(MAX_CEO_CHAT_COMMAND_BYTES).toBe(768 * 1024);
    const padding = MAX_CEO_CHAT_COMMAND_BYTES - chatCommandBytes(request);
    const exact = { ...request, message: request.message + "a".repeat(padding) };
    expect(chatCommandBytes(exact)).toBe(MAX_CEO_CHAT_COMMAND_BYTES);
    expect(link.fits(exact)).toBe(true);
    expect(link.fits({ ...exact, message: exact.message + "a" })).toBe(false);
    expect(link.fits(request)).toBe(true);
  });

  it("refuse d'envoyer quand l'ordinateur n'est pas relié", () => {
    const { channel, link } = setup();
    channel.open = false;
    expect(link.send(request)).toBe(false);
    expect(link.cancel("r1")).toBe(false);
  });

  it("ne transmet que les événements d'une demande qu'il a envoyée", () => {
    const { channel, link, notices } = setup();
    channel.receive(delta("r1", 0));
    link.send(request);
    channel.receive(delta("autre", 0));
    channel.receive(delta("r1", 0));
    expect(notices.map((n) => n.type)).toEqual(["delta"]);
  });

  it("ignore les morceaux rejoués, en double ou hors séquence (déduplication par seq)", () => {
    const { channel, link, notices } = setup();
    link.send(request);
    channel.receive(delta("r1", 0, "a"));
    channel.receive(delta("r1", 0, "a"));
    channel.receive(delta("r1", 2, "c"));
    channel.receive(delta("r1", 1, "b"));
    channel.receive(delta("r1", 2, "c"), true);
    expect(notices.map((n) => (n.type === "delta" ? n.text : n.type))).toEqual(["a", "b"]);
  });

  it("ne transmet qu'une proposition par demande", () => {
    const { channel, link, notices } = setup();
    link.send(request);
    const proposal = { type: "ceo.proposal", requestId: "r1", proposal: PROPOSAL };
    channel.receive(proposal);
    channel.receive(proposal);
    expect(notices.filter((n) => n.type === "proposal")).toHaveLength(1);
  });

  it("termine la demande sur done ou failed : plus rien n'est transmis, le doublon est ignoré (requestId)", () => {
    const { channel, link, notices } = setup();
    link.send(request);
    const done = { type: "ceo.done", requestId: "r1", text: "Fini.", truncated: false };
    channel.receive(done);
    channel.receive(done);
    channel.receive(delta("r1", 0));
    channel.receive({ type: "ceo.chat_failed", requestId: "r1", reason: "timeout", message: "" });
    expect(notices.map((n) => n.type)).toEqual(["done"]);
    link.send({ ...request, requestId: "r2" });
    channel.receive({ type: "ceo.chat_failed", requestId: "r2", reason: "cancelled", message: "" });
    channel.receive(delta("r2", 0));
    expect(notices.map((n) => n.type)).toEqual(["done", "failed"]);
  });

  it("annonce la perte du lien et oublie les demandes en cours", () => {
    const { channel, link, notices } = setup();
    link.send(request);
    channel.unlink();
    channel.receive(delta("r1", 0));
    expect(notices).toEqual([{ type: "unlinked" }]);
  });

  it("un ceo.done illisible termine la demande en échec, une seule fois", () => {
    const { channel, link, notices } = setup();
    link.send(request);
    channel.receive({ type: "ceo.done", requestId: "r1", text: "  ", truncated: false });
    channel.receive({ type: "ceo.done", requestId: "r1", text: "ok", truncated: false });
    expect(notices).toEqual([
      {
        type: "failed",
        requestId: "r1",
        reason: "execution_error",
        message: "Réponse du CEO illisible.",
      },
    ]);
  });

  it("se désabonne du canal", () => {
    const { channel, link } = setup();
    const other = link.subscribe(() => {});
    other();
    expect(channel.listeners.size).toBe(1);
  });
});

describe("recrutement (#302)", () => {
  const RECRUITMENT = {
    kind: "recruitment",
    profileId: "reviewer",
    officeId: "studio",
    reason: "Personne ne relit.",
  };
  const wrap = (proposal: unknown) =>
    toChatNotice({ type: "ceo.proposal", requestId: "r", proposal });

  it("lit la proposition : raison rognée, champs superflus retirés", () => {
    expect(wrap({ ...RECRUITMENT, reason: "  Utile. ", name: "Rose" })).toEqual({
      type: "proposal",
      requestId: "r",
      proposal: { ...RECRUITMENT, reason: "Utile." },
    });
  });

  it("refuse un profil, un bureau ou une raison hors forme", () => {
    for (const bad of [
      { ...RECRUITMENT, profileId: "" },
      { ...RECRUITMENT, profileId: "x".repeat(201) },
      { ...RECRUITMENT, officeId: 3 },
      { ...RECRUITMENT, reason: " " },
      { ...RECRUITMENT, reason: "x".repeat(MAX_CEO_REASON_LENGTH + 1) },
    ]) {
      expect(wrap(bad)).toBeNull();
    }
  });

  const studio = { officeId: "studio", name: "Studio", project: "" };
  const request: ChatRequest = {
    requestId: "r1",
    message: "Bonjour",
    history: [],
    summary: "",
    model: "",
    context: {
      now: 1,
      timeZone: "UTC",
      offices: [{ ...studio, seats: 4, headcount: 1 }],
      team: [],
      tasks: [],
      tasksTruncated: false,
      routines: [],
      routinesTruncated: false,
      recruitableProfiles: [{ profileId: "reviewer", role: "Relectrice" }],
    },
  };
  const sentContext = (version: number | null) => {
    const channel = new FakeChannel();
    new BridgeCeoChatLink(channel, () => version).send(request);
    return (channel.posted[0] as unknown as ChatRequest).context;
  };

  it("v31 : profils recrutables et places sont transmis", () => {
    expect(sentContext(31)).toEqual(request.context);
  });

  it("avant la v31, ou version inconnue : ni profils ni places", () => {
    for (const version of [30, 27, null]) {
      const context = sentContext(version);
      expect(context).not.toHaveProperty("recruitableProfiles");
      expect(context.offices).toEqual([studio]);
    }
  });
});
