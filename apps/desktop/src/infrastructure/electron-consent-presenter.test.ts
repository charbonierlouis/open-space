import { describe, expect, it } from "vitest";
import type {
  ConsentAnswer,
  ConsentCollects,
  ConsentPresenter,
  ConsentPrompt,
} from "../application/ports/consent-presenter";
import { ElectronConsentPresenter } from "./electron-consent-presenter";

const prompt = (collects: ConsentCollects): ConsentPrompt => ({
  title: "t",
  lines: [],
  warnings: [],
  collects,
});

describe("ElectronConsentPresenter (aiguillage selon la saisie demandée)", () => {
  const make = () => {
    const calls: string[] = [];
    const named = (name: string): ConsentPresenter => ({
      present: async () => {
        calls.push(name);
        return { approved: false } satisfies ConsentAnswer;
      },
    });
    return { calls, presenter: new ElectronConsentPresenter(named("boîte"), named("fenêtre")) };
  };

  it("sans saisie : boîte native", async () => {
    const { calls, presenter } = make();
    await presenter.present(prompt("none"), new AbortController().signal);
    expect(calls).toEqual(["boîte"]);
  });

  it.each([["environment"], ["access_key"]] as const)(
    "saisie masquée (%s) : fenêtre dédiée",
    async (collects) => {
      const { calls, presenter } = make();
      await presenter.present(prompt(collects), new AbortController().signal);
      expect(calls).toEqual(["fenêtre"]);
    },
  );
});
