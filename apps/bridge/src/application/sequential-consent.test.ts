import { describe, expect, it, vi } from "vitest";
import { FakeLocalConsent } from "../testing/fake-tool-ports";
import { SequentialConsent } from "./sequential-consent";

const prompt = (title: string) => ({ title, lines: [], warnings: [], collects: "none" as const });

describe("SequentialConsent : une invite locale à la fois", () => {
  it("n'affiche la demande suivante qu'après la réponse à la précédente", async () => {
    const inner = new FakeLocalConsent();
    const consent = new SequentialConsent(inner);
    const signal = new AbortController().signal;
    const first = consent.ask(prompt("A"), signal);
    const second = consent.ask(prompt("B"), signal);
    await vi.waitFor(() => expect(inner.asked.map((p) => p.title)).toEqual(["A"]));
    inner.answer({ approved: true });
    expect(await first).toEqual({ approved: true });
    await vi.waitFor(() => expect(inner.asked.map((p) => p.title)).toEqual(["A", "B"]));
    inner.answer({ approved: false });
    expect(await second).toEqual({ approved: false });
  });

  it("une saisie qui échoue ne bloque pas la file", async () => {
    const inner = new FakeLocalConsent();
    const consent = new SequentialConsent(inner);
    const signal = new AbortController().signal;
    const first = consent.ask(prompt("A"), signal);
    const second = consent.ask(prompt("B"), signal);
    await vi.waitFor(() => expect(inner.asked).toHaveLength(1));
    inner.fail(new Error("tty"));
    await expect(first).rejects.toThrow("tty");
    await vi.waitFor(() => expect(inner.asked).toHaveLength(2));
    inner.answer({ approved: true });
    expect(await second).toEqual({ approved: true });
  });

  it("une demande déjà interrompue en attente est refusée sans être affichée", async () => {
    const inner = new FakeLocalConsent();
    const consent = new SequentialConsent(inner);
    const controller = new AbortController();
    const first = consent.ask(prompt("A"), new AbortController().signal);
    const second = consent.ask(prompt("B"), controller.signal);
    controller.abort();
    await vi.waitFor(() => expect(inner.asked).toHaveLength(1));
    inner.answer({ approved: true });
    await first;
    expect(await second).toEqual({ approved: false });
    expect(inner.asked.map((p) => p.title)).toEqual(["A"]);
  });

  it("reflète `interactive` du consentement enveloppé", () => {
    const inner = new FakeLocalConsent();
    const consent = new SequentialConsent(inner);
    inner.interactive = false;
    expect(consent.interactive).toBe(false);
  });
});
