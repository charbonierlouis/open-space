import {
  MAX_BROWSER_ACTION_MESSAGE_LENGTH,
  MAX_BROWSER_ACTION_TARGET_LENGTH,
  MAX_BROWSER_URL_LENGTH,
} from "@open-space/shared/contracts";
import { describe, expect, it } from "vitest";
import type { BrowserJournalEntry } from "../../domain/browser/browser-session";
import { toBridgeEvent } from "./event-mapper";

const entry = (over: Partial<BrowserJournalEntry> = {}): BrowserJournalEntry => ({
  actionId: "act-1",
  kind: "click",
  url: "https://example.com/",
  outcome: "done",
  timestamp: 42,
  ...over,
});
const action = (e: BrowserJournalEntry) =>
  toBridgeEvent({ kind: "BrowserActionRecorded", agentId: "a1", taskId: "t1", entry: e });

describe("toBridgeEvent — navigateur (#120)", () => {
  it("BrowserActionRecorded → browser.action à plat, champs facultatifs seulement s'ils existent", () => {
    expect(action(entry())).toEqual({
      type: "browser.action",
      agentId: "a1",
      taskId: "t1",
      actionId: "act-1",
      kind: "click",
      url: "https://example.com/",
      outcome: "done",
      timestamp: 42,
    });
    expect(
      action(
        entry({
          kind: "type",
          target: "textbox « Nom »",
          outcome: "awaiting_permission",
          sensitive: "form_submit",
          typedLength: 7,
          requestId: "req-1",
          message: "en attente",
        }),
      ),
    ).toEqual({
      type: "browser.action",
      agentId: "a1",
      taskId: "t1",
      actionId: "act-1",
      kind: "type",
      target: "textbox « Nom »",
      url: "https://example.com/",
      outcome: "awaiting_permission",
      sensitive: "form_submit",
      typedLength: 7,
      requestId: "req-1",
      message: "en attente",
      timestamp: 42,
    });
  });

  it("recopie champ par champ : un champ inattendu (valeur saisie) n'atteint jamais le protocole", () => {
    const hostile = { ...entry(), text: "S3CR3T", value: "S3CR3T" } as BrowserJournalEntry;
    expect(JSON.stringify(action(hostile))).not.toContain("S3CR3T");
  });

  it("borne l'URL, la cible et le message aux limites du protocole", () => {
    const event = action(
      entry({
        url: `https://example.com/${"a".repeat(5_000)}`,
        target: "t".repeat(500),
        message: "m".repeat(500),
      }),
    );
    if (event.type !== "browser.action") throw new Error("browser.action attendu");
    expect(event.url.length).toBeLessThanOrEqual(MAX_BROWSER_URL_LENGTH);
    expect(event.target!.length).toBeLessThanOrEqual(MAX_BROWSER_ACTION_TARGET_LENGTH);
    expect(event.message!.length).toBeLessThanOrEqual(MAX_BROWSER_ACTION_MESSAGE_LENGTH);
  });

  it("neutralise la cible et le message (texte venu de la page)", () => {
    const event = action(entry({ target: "ok‮\u001b[2J", message: "a\nb" }));
    if (event.type !== "browser.action") throw new Error("browser.action attendu");
    // eslint-disable-next-line no-control-regex -- vérification d'absence de contrôles
    expect(`${event.target}${event.message}`).not.toMatch(/[\u0000-\u001f‮]/);
  });

  it("BrowserStateChanged → browser.state (taskId, url et message facultatifs)", () => {
    expect(toBridgeEvent({ kind: "BrowserStateChanged", agentId: "a1", state: "idle" })).toEqual({
      type: "browser.state",
      agentId: "a1",
      state: "idle",
    });
    expect(
      toBridgeEvent({
        kind: "BrowserStateChanged",
        agentId: "a1",
        taskId: "t1",
        state: "active",
        url: "https://example.com/",
        message: "ok",
      }),
    ).toEqual({
      type: "browser.state",
      agentId: "a1",
      taskId: "t1",
      state: "active",
      url: "https://example.com/",
      message: "ok",
    });
  });

  it("borne l'URL et le message de l'état", () => {
    const event = toBridgeEvent({
      kind: "BrowserStateChanged",
      agentId: "a1",
      state: "active",
      url: `https://example.com/${"a".repeat(5_000)}`,
      message: "m".repeat(500),
    });
    if (event.type !== "browser.state") throw new Error("browser.state attendu");
    expect(event.url!.length).toBeLessThanOrEqual(MAX_BROWSER_URL_LENGTH);
    expect(event.message!.length).toBeLessThanOrEqual(MAX_BROWSER_ACTION_MESSAGE_LENGTH);
  });
});
