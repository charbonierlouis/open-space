import { describe, expect, it } from "vitest";
import { FakeConsentPresenter, FakeLogger } from "../testing/fakes";
import { AnswerConsentRequests } from "./answer-consent-requests";
import type { ConsentAnswer, ConsentPrompt } from "./ports/consent-presenter";

const SECRET = "SUPER-SECRET-VALUE-123";
const PROMPT: ConsentPrompt = {
  title: "Demande de liaison de l'outil « Slack »",
  lines: ["  Origine : http://localhost:3000"],
  warnings: [],
  collects: "access_key",
};

/** Laisse les promesses déjà résolues se dérouler (microtâches). */
const flush = async () => {
  for (let i = 0; i < 10; i += 1) await Promise.resolve();
};

function setup() {
  const presenter = new FakeConsentPresenter();
  const logger = new FakeLogger();
  const replies: Array<{ requestId: number; decision: ConsentAnswer }> = [];
  const useCase = new AnswerConsentRequests(
    presenter,
    (requestId, decision) => replies.push({ requestId, decision }),
    logger,
  );
  return { presenter, logger, replies, useCase };
}

describe("AnswerConsentRequests", () => {
  it("affiche la demande puis renvoie l'accord, apparié par requestId", async () => {
    const { presenter, replies, useCase } = setup();
    useCase.request(3, PROMPT);
    expect(presenter.prompts).toEqual([PROMPT]);
    expect(replies).toEqual([]);
    presenter.answer({ approved: true });
    await flush();
    expect(replies).toEqual([{ requestId: 3, decision: { approved: true } }]);
  });

  it("renvoie la clé saisie à l'hôte sans jamais la journaliser", async () => {
    const { presenter, replies, logger, useCase } = setup();
    const decision: ConsentAnswer = {
      approved: true,
      credential: { kind: "headers", headers: { Authorization: `Bearer ${SECRET}` } },
    };
    useCase.request(1, PROMPT);
    presenter.answer(decision);
    await flush();
    expect(replies).toEqual([{ requestId: 1, decision }]);
    expect(JSON.stringify([logger.infos, logger.errors])).not.toContain(SECRET);
  });

  it("renvoie le refus de l'utilisateur", async () => {
    const { presenter, replies, useCase } = setup();
    useCase.request(2, PROMPT);
    presenter.answer({ approved: false });
    await flush();
    expect(replies).toEqual([{ requestId: 2, decision: { approved: false } }]);
  });

  it("refuse (et le consigne sans détail) quand l'affichage échoue", async () => {
    const { presenter, replies, logger, useCase } = setup();
    presenter.failure = new Error(`boîte cassée ${SECRET}`);
    useCase.request(5, PROMPT);
    await flush();
    expect(replies).toEqual([{ requestId: 5, decision: { approved: false } }]);
    expect(logger.errors).toHaveLength(1);
    expect(JSON.stringify(logger.errors)).not.toContain(SECRET);
  });

  it("l'annulation ferme l'affichage et ne renvoie aucune réponse (l'hôte a déjà abandonné)", async () => {
    const { presenter, replies, useCase } = setup();
    useCase.request(4, PROMPT);
    useCase.cancel(4);
    expect(presenter.signals[0]?.aborted).toBe(true);
    await flush();
    expect(replies).toEqual([]);
  });

  it("annuler une demande inconnue ou déjà traitée est sans effet", async () => {
    const { presenter, replies, useCase } = setup();
    useCase.cancel(9);
    useCase.request(1, PROMPT);
    presenter.answer({ approved: true });
    await flush();
    useCase.cancel(1);
    expect(replies).toHaveLength(1);
  });

  it("une seule demande à la fois : la seconde est refusée aussitôt, la première reste affichée", async () => {
    const { presenter, replies, useCase } = setup();
    useCase.request(1, PROMPT);
    useCase.request(2, PROMPT);
    expect(presenter.prompts).toHaveLength(1);
    expect(replies).toEqual([{ requestId: 2, decision: { approved: false } }]);
    presenter.answer({ approved: true });
    await flush();
    expect(replies.at(-1)).toEqual({ requestId: 1, decision: { approved: true } });
  });

  it("une nouvelle demande est possible après la réponse", async () => {
    const { presenter, replies, useCase } = setup();
    useCase.request(1, PROMPT);
    presenter.answer({ approved: false });
    await flush();
    useCase.request(2, PROMPT);
    expect(presenter.prompts).toHaveLength(2);
    presenter.answer({ approved: true });
    await flush();
    expect(replies.map((r) => r.requestId)).toEqual([1, 2]);
  });

  it("cancelAll (hôte disparu) ferme l'affichage sans répondre", async () => {
    const { presenter, replies, useCase } = setup();
    useCase.request(1, PROMPT);
    useCase.cancelAll();
    expect(presenter.signals[0]?.aborted).toBe(true);
    await flush();
    expect(replies).toEqual([]);
  });

  it("après une annulation, une nouvelle demande est présentée même si l'afficheur ignore le signal", async () => {
    const shown: ConsentPrompt[] = [];
    const replies: number[] = [];
    // Afficheur défaillant : il ne résout jamais et ignore le signal.
    const useCase = new AnswerConsentRequests(
      {
        present: (prompt) => {
          shown.push(prompt);
          return new Promise<ConsentAnswer>(() => {});
        },
      },
      (requestId) => void replies.push(requestId),
      new FakeLogger(),
    );
    useCase.request(1, PROMPT);
    useCase.cancel(1);
    useCase.request(2, PROMPT);
    expect(shown).toHaveLength(2);
    expect(replies).toEqual([]);
    useCase.cancelAll();
    useCase.request(3, PROMPT);
    expect(shown).toHaveLength(3);
    await flush();
  });
});
