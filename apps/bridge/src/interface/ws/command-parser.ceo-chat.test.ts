import {
  MAX_CEO_CHAT_COMMAND_BYTES,
  MAX_CEO_CHAT_HISTORY_MESSAGES,
  MAX_CEO_CHAT_MESSAGE_LENGTH,
  MAX_CEO_CHAT_OFFICES,
  MAX_CEO_CHAT_ROUTINES,
  MAX_CEO_CHAT_SUMMARY_LENGTH,
  MAX_CEO_CHAT_TASKS,
  MAX_CEO_CHAT_TURN_LENGTH,
} from "@open-space/shared/domain";
import { MAX_CEO_TEAM_SIZE } from "@open-space/shared/contracts";
import { describe, expect, it } from "vitest";
import { chatContext, chatRequest, recruitmentContext } from "../../testing/ceo-chat-fixtures";
import { parseAppCommand } from "./command-parser";

const parse = (raw: unknown) => parseAppCommand(JSON.stringify(raw));

const MESSAGE = {
  type: "ceo.message",
  requestId: "m1",
  message: "Où en est-on ?",
  history: [] as unknown[],
  summary: "",
  context: chatContext() as unknown as Record<string, unknown>,
  model: "",
};
const withContext = (patch: Record<string, unknown>) => ({
  ...MESSAGE,
  context: { ...MESSAGE.context, ...patch },
});
const text = (n: number) => "x".repeat(n);

describe("ceo.message (#126)", () => {
  it("traduit la commande valide en demande de discussion", () => {
    expect(parse(MESSAGE)).toEqual({
      ok: true,
      command: { kind: "chatWithCeo", request: chatRequest() },
    });
  });

  it("rogne le message, garde l'historique et le résumé, retire les champs superflus", () => {
    const history = [
      { author: "user", text: "Salut", extra: 1 },
      {
        author: "ceo",
        text: "",
        proposal: { title: "Titre", agentId: "a1", outcome: "accepted", extra: 1 },
      },
      { author: "ceo", text: "Voilà" },
    ];
    const result = parse({
      ...MESSAGE,
      message: "  Bonjour  ",
      summary: "  Résumé  ",
      history,
      extra: "x",
    });
    expect(result).toEqual({
      ok: true,
      command: {
        kind: "chatWithCeo",
        request: chatRequest({
          message: "Bonjour",
          summary: "Résumé",
          history: [
            { author: "user", text: "Salut" },
            {
              author: "ceo",
              text: "",
              proposal: { title: "Titre", agentId: "a1", outcome: "accepted" },
            },
            { author: "ceo", text: "Voilà" },
          ],
        }),
      },
    });
  });

  it("accepte un modèle conforme", () => {
    expect(parse({ ...MESSAGE, model: "claude-sonnet-5" })).toMatchObject({
      ok: true,
      command: { kind: "chatWithCeo", request: { model: "claude-sonnet-5" } },
    });
  });

  it("requestId illisible : error (aucun refus adressable)", () => {
    for (const requestId of [undefined, null, 3, "", "a b", "x".repeat(65), "a/b"]) {
      expect(parse({ ...MESSAGE, requestId })).toMatchObject({
        ok: false,
        error: expect.stringContaining("requestId"),
      });
    }
  });

  const invalid = (raw: unknown) => {
    const result = parse(raw);
    expect(result).toMatchObject({
      ok: true,
      command: { kind: "chatWithCeoInvalid", requestId: "m1" },
    });
    return result;
  };

  it("message absent, vide ou trop long : invalid_request", () => {
    invalid({ ...MESSAGE, message: undefined });
    invalid({ ...MESSAGE, message: "   " });
    invalid({ ...MESSAGE, message: 3 });
    invalid({ ...MESSAGE, message: text(MAX_CEO_CHAT_MESSAGE_LENGTH + 1) });
    expect(parse({ ...MESSAGE, message: text(MAX_CEO_CHAT_MESSAGE_LENGTH) })).toMatchObject({
      command: { kind: "chatWithCeo" },
    });
  });

  it("le refus ne reprend pas le contenu fourni", () => {
    const result = invalid({ ...MESSAGE, model: "-secret --flag" });
    expect(JSON.stringify(result)).not.toContain("secret");
  });

  it("modèle hors motif : invalid_request", () => {
    invalid({ ...MESSAGE, model: "--dangereux" });
    invalid({ ...MESSAGE, model: 3 });
    invalid({ ...MESSAGE, model: undefined });
  });

  it("historique hors forme ou hors bornes : invalid_request", () => {
    const turn = { author: "user", text: "ok" };
    invalid({ ...MESSAGE, history: "x" });
    invalid({ ...MESSAGE, history: Array(MAX_CEO_CHAT_HISTORY_MESSAGES + 1).fill(turn) });
    invalid({ ...MESSAGE, history: [{ author: "system", text: "ok" }] });
    invalid({ ...MESSAGE, history: [{ author: "user", text: 3 }] });
    invalid({
      ...MESSAGE,
      history: [{ author: "user", text: text(MAX_CEO_CHAT_TURN_LENGTH + 1) }],
    });
    invalid({ ...MESSAGE, history: [{ author: "user", text: "" }] });
    invalid({ ...MESSAGE, history: [{ author: "ceo", text: "" }] });
    invalid({ ...MESSAGE, history: [null] });
    expect(
      parse({ ...MESSAGE, history: Array(MAX_CEO_CHAT_HISTORY_MESSAGES).fill(turn) }),
    ).toMatchObject({ command: { kind: "chatWithCeo" } });
  });

  it("rappel de proposition : réservé au CEO, bien formé", () => {
    const trace = { title: "T", agentId: "a1", outcome: "pending" };
    invalid({ ...MESSAGE, history: [{ author: "user", text: "x", proposal: trace }] });
    invalid({
      ...MESSAGE,
      history: [{ author: "ceo", text: "x", proposal: { ...trace, outcome: "?" } }],
    });
    invalid({
      ...MESSAGE,
      history: [{ author: "ceo", text: "x", proposal: { ...trace, title: 3 } }],
    });
    invalid({
      ...MESSAGE,
      history: [{ author: "ceo", text: "x", proposal: { ...trace, agentId: "" } }],
    });
    invalid({
      ...MESSAGE,
      history: [{ author: "ceo", text: "x", proposal: { ...trace, title: text(201) } }],
    });
    invalid({ ...MESSAGE, history: [{ author: "ceo", text: "x", proposal: "oui" }] });
  });

  it("résumé hors forme ou trop long : invalid_request", () => {
    invalid({ ...MESSAGE, summary: 3 });
    invalid({ ...MESSAGE, summary: text(MAX_CEO_CHAT_SUMMARY_LENGTH + 1) });
  });

  it("contexte absent ou hors forme : invalid_request", () => {
    invalid({ ...MESSAGE, context: undefined });
    invalid({ ...MESSAGE, context: [] });
    invalid(withContext({ now: "hier" }));
    invalid(withContext({ now: Number.POSITIVE_INFINITY }));
    invalid(withContext({ now: 8.64e15 + 1 }));
    invalid(withContext({ now: -1 }));
    invalid(withContext({ tasksTruncated: "non" }));
    invalid(withContext({ routinesTruncated: undefined }));
  });

  it("heure du contexte : toute la plage d'une Date est acceptée, rien au-delà", () => {
    for (const now of [0, 8.64e15]) {
      const result = parse(withContext({ now }));
      expect(result.ok).toBe(true);
    }
  });

  it("fuseau horaire hors motif : invalid_request", () => {
    invalid(withContext({ timeZone: "Europe/Paris; rm -rf" }));
    invalid(withContext({ timeZone: "" }));
    invalid(withContext({ timeZone: 3 }));
  });

  it("bureaux : bornes, unicité, forme", () => {
    const office = (i: number) => ({ officeId: `o${i}`, name: "N", project: "" });
    invalid(withContext({ offices: "x" }));
    invalid(
      withContext({
        offices: Array.from({ length: MAX_CEO_CHAT_OFFICES + 1 }, (_, i) => office(i)),
      }),
    );
    invalid(withContext({ offices: [office(1), office(1)] }));
    invalid(withContext({ offices: [{ ...office(1), name: "" }] }));
    invalid(withContext({ offices: [{ ...office(1), name: text(256) }] }));
    invalid(withContext({ offices: [{ ...office(1), project: text(256) }] }));
    invalid(withContext({ offices: [{ ...office(1), officeId: "" }] }));
  });

  it("équipe : bornes, unicité, forme, bureau présent dans les bureaux", () => {
    const [ada] = chatContext().team;
    const member = (i: number) => ({ ...ada!, agentId: `a${i}` });
    invalid(withContext({ team: "x" }));
    invalid(
      withContext({ team: Array.from({ length: MAX_CEO_TEAM_SIZE + 1 }, (_, i) => member(i)) }),
    );
    invalid(withContext({ team: [member(1), member(1)] }));
    invalid(withContext({ team: [{ ...member(1), name: "" }] }));
    invalid(withContext({ team: [{ ...member(1), busy: "oui" }] }));
    invalid(withContext({ team: [{ ...member(1), officeId: "inconnu" }] }));
  });

  it("tâches : bornes, unicité, statut, forme", () => {
    const task = (i: number) => ({
      taskId: `t${i}`,
      title: "T",
      status: "todo",
      officeId: "o1",
      agentId: null,
      failed: false,
    });
    invalid(withContext({ tasks: "x" }));
    invalid(
      withContext({ tasks: Array.from({ length: MAX_CEO_CHAT_TASKS + 1 }, (_, i) => task(i)) }),
    );
    invalid(withContext({ tasks: [task(1), task(1)] }));
    invalid(withContext({ tasks: [{ ...task(1), title: "" }] }));
    invalid(withContext({ tasks: [{ ...task(1), title: text(201) }] }));
    invalid(withContext({ tasks: [{ ...task(1), status: "archived" }] }));
    invalid(withContext({ tasks: [{ ...task(1), agentId: 3 }] }));
    invalid(withContext({ tasks: [{ ...task(1), failed: "non" }] }));
    invalid(withContext({ tasks: [{ ...task(1), officeId: "" }] }));
    expect(parse(withContext({ tasks: [task(1)] }))).toMatchObject({
      command: { kind: "chatWithCeo" },
    });
  });

  it("routines : bornes, unicité, forme", () => {
    const routine = (i: number) => ({
      routineId: `r${i}`,
      title: "R",
      active: false,
      officeId: "o1",
      assigneeName: "CEO",
      scheduleLabel: "Chaque jour",
      nextRunAt: null,
    });
    invalid(withContext({ routines: "x" }));
    invalid(
      withContext({
        routines: Array.from({ length: MAX_CEO_CHAT_ROUTINES + 1 }, (_, i) => routine(i)),
      }),
    );
    invalid(withContext({ routines: [routine(1), routine(1)] }));
    invalid(withContext({ routines: [{ ...routine(1), title: "" }] }));
    invalid(withContext({ routines: [{ ...routine(1), active: "oui" }] }));
    invalid(withContext({ routines: [{ ...routine(1), assigneeName: text(256) }] }));
    invalid(withContext({ routines: [{ ...routine(1), scheduleLabel: 3 }] }));
    invalid(withContext({ routines: [{ ...routine(1), nextRunAt: "demain" }] }));
    expect(parse(withContext({ routines: [{ ...routine(1), nextRunAt: 5 }] }))).toMatchObject({
      command: { kind: "chatWithCeo" },
    });
  });

  it("commande plus grosse que MAX_CEO_CHAT_COMMAND_BYTES : invalid_request", () => {
    const filler = "é".repeat(MAX_CEO_CHAT_COMMAND_BYTES / 2);
    invalid({ ...MESSAGE, extra: filler });
  });
});

describe("ceo.chat_cancel (#126)", () => {
  it("traduit l'annulation", () => {
    expect(parse({ type: "ceo.chat_cancel", requestId: "m1" })).toEqual({
      ok: true,
      command: { kind: "cancelCeoChat", requestId: "m1" },
    });
  });

  it("requestId illisible : error", () => {
    for (const requestId of [undefined, 3, "", "a b"]) {
      expect(parse({ type: "ceo.chat_cancel", requestId })).toMatchObject({
        ok: false,
        error: expect.stringContaining("requestId"),
      });
    }
  });
});

describe("ceo.message : contexte de recrutement (v31)", () => {
  const context = recruitmentContext();
  const office = { officeId: "o1", name: "Studio", project: "" };
  const profile = { profileId: "reviewer", role: "Relecteur" };

  it("transmet les places, les effectifs et les profils recrutables", () => {
    expect(parse({ ...MESSAGE, context })).toEqual({
      ok: true,
      command: { kind: "chatWithCeo", request: chatRequest({ context }) },
    });
  });

  it.each([
    ["places sans effectif", { offices: [{ ...office, seats: 2 }], team: [] }],
    ["effectif sans places", { offices: [{ ...office, headcount: 2 }], team: [] }],
    ["places négatives", { offices: [{ ...office, seats: -1, headcount: 0 }], team: [] }],
    ["effectif décimal", { offices: [{ ...office, seats: 2, headcount: 0.5 }], team: [] }],
    ["profils non listés", { recruitableProfiles: {} }],
    ["profil sans identifiant", { recruitableProfiles: [{ ...profile, profileId: "" }] }],
    ["identifiant trop long", { recruitableProfiles: [{ ...profile, profileId: text(201) }] }],
    ["rôle vide", { recruitableProfiles: [{ ...profile, role: "" }] }],
    ["profil en double", { recruitableProfiles: [profile, profile] }],
    [
      "trop de profils",
      {
        recruitableProfiles: Array.from({ length: 101 }, (_, i) => ({
          ...profile,
          profileId: `p${i}`,
        })),
      },
    ],
  ])("refuse : %s", (_label, patch) => {
    expect(parse(withContext(patch))).toMatchObject({
      ok: true,
      command: { kind: "chatWithCeoInvalid", requestId: "m1" },
    });
  });
});
