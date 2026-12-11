import { describe, expect, it } from "vitest";
import type { DiscoveryReport } from "../domain/tool-import";
import type { ImportOutcome } from "./import-installed-tools";
import {
  INITIAL_IMPORT_FLOW,
  applyImportFlow,
  startImportFlow,
  type ImportFlowState,
} from "./tool-import-flow";

const report: DiscoveryReport = {
  sources: [{ source: "claude_desktop", state: "ok" }],
  entries: [
    {
      entryId: "e1",
      origins: [{ source: "claude_desktop" }],
      secretCount: 1,
      storableSecretCount: 1,
      importable: true,
      tool: {
        id: "a",
        kind: "connector",
        name: "A",
        transport: "http",
        url: "https://a.example.com",
      },
    },
  ],
  truncated: false,
};

const outcome: ImportOutcome = {
  added: [
    {
      entryId: "e1",
      tool: {
        id: "a",
        kind: "connector",
        name: "A",
        transport: "http",
        url: "https://a.example.com",
      },
    },
  ],
  failed: [],
  secrets: { requested: 1, requestId: "r1", sent: true },
};

const ready = (): ImportFlowState =>
  applyImportFlow(startImportFlow(), { type: "discovered", report });

describe("flux de la boîte « Importer depuis mon Claude » (#148)", () => {
  it("démarre en attente de la liste, rien de coché", () => {
    expect(INITIAL_IMPORT_FLOW).toEqual({ phase: "idle" });
    expect(startImportFlow()).toEqual({ phase: "loading" });
  });

  it("la liste reçue ouvre la sélection, vide", () => {
    const state = ready();
    expect(state).toMatchObject({ phase: "ready", report });
    expect(state.phase === "ready" && state.selection.checked.size).toBe(0);
  });

  it("une liste qui arrive hors attente est ignorée", () => {
    expect(applyImportFlow(INITIAL_IMPORT_FLOW, { type: "discovered", report })).toBe(
      INITIAL_IMPORT_FLOW,
    );
  });

  it("une nouvelle liste pendant la sélection la remplace et la vide", () => {
    let state = ready();
    state = applyImportFlow(state, { type: "toggle", entryId: "e1" });
    state = applyImportFlow(state, { type: "discovered", report });
    expect(state.phase === "ready" && state.selection.checked.size).toBe(0);
  });

  it("cocher une entrée, puis garder ses secrets", () => {
    let state = ready();
    state = applyImportFlow(state, { type: "toggle", entryId: "e1" });
    state = applyImportFlow(state, { type: "keep_secrets", entryId: "e1" });
    expect(state.phase === "ready" && [...state.selection.checked]).toEqual(["e1"]);
    expect(state.phase === "ready" && [...state.selection.keepSecrets]).toEqual(["e1"]);
  });

  it("cocher hors de la sélection ne change rien", () => {
    const state = startImportFlow();
    expect(applyImportFlow(state, { type: "toggle", entryId: "e1" })).toBe(state);
  });

  it("l'import en cours garde la sélection et ignore les cases", () => {
    let state = applyImportFlow(ready(), { type: "toggle", entryId: "e1" });
    state = applyImportFlow(state, { type: "importing" });
    expect(state.phase).toBe("importing");
    expect(applyImportFlow(state, { type: "toggle", entryId: "e1" })).toBe(state);
  });

  it("l'issue de l'import est gardée, sans réponse du coffre", () => {
    let state = applyImportFlow(ready(), { type: "importing" });
    state = applyImportFlow(state, { type: "imported", outcome });
    expect(state).toEqual({ phase: "done", outcome, reply: null });
  });

  it("la réponse du coffre complète l'issue", () => {
    let state: ImportFlowState = { phase: "done", outcome, reply: null };
    const reply = {
      requestId: "r1",
      results: [{ entryId: "e1", toolId: "a", outcome: "stored" as const }],
    };
    state = applyImportFlow(state, { type: "secrets_stored", reply });
    expect(state).toEqual({ phase: "done", outcome, reply });
  });

  it("la réponse d'une autre demande est ignorée", () => {
    const state: ImportFlowState = { phase: "done", outcome, reply: null };
    expect(
      applyImportFlow(state, {
        type: "secrets_stored",
        reply: { requestId: "autre", results: [] },
      }),
    ).toBe(state);
  });

  it("rien n'est parti ou délai dépassé : indisponible", () => {
    expect(applyImportFlow(startImportFlow(), { type: "unavailable" })).toEqual({
      phase: "unavailable",
    });
  });

  it("la perte du lien invalide la liste", () => {
    expect(applyImportFlow(ready(), { type: "unlinked" })).toEqual({ phase: "unavailable" });
  });

  it("perte du lien pendant l'attente du coffre : réponse perdue", () => {
    const done: ImportFlowState = { phase: "done", outcome, reply: null };
    expect(applyImportFlow(done, { type: "unlinked" })).toEqual({
      phase: "done",
      outcome,
      reply: null,
      secretsIssue: "lost",
    });
  });

  it("délai dépassé pendant l'attente du coffre : réponse perdue", () => {
    const done: ImportFlowState = { phase: "done", outcome, reply: null };
    expect(applyImportFlow(done, { type: "secrets_timeout" })).toMatchObject({
      secretsIssue: "lost",
    });
  });

  it("une erreur portant le requestId de la demande : rangement refusé", () => {
    const done: ImportFlowState = { phase: "done", outcome, reply: null };
    expect(applyImportFlow(done, { type: "secrets_error", requestId: "r1" })).toMatchObject({
      secretsIssue: "refused",
    });
  });

  it("une erreur d'une autre demande est ignorée", () => {
    const done: ImportFlowState = { phase: "done", outcome, reply: null };
    expect(applyImportFlow(done, { type: "secrets_error", requestId: "autre" })).toBe(done);
  });

  it("rien n'est perdu si la réponse est déjà arrivée ou si aucun rangement n'était demandé", () => {
    const reply = {
      requestId: "r1",
      results: [{ entryId: "e1", toolId: "a", outcome: "stored" as const }],
    };
    const answered: ImportFlowState = { phase: "done", outcome, reply };
    expect(applyImportFlow(answered, { type: "unlinked" })).toBe(answered);
    expect(applyImportFlow(answered, { type: "secrets_timeout" })).toBe(answered);
    const none: ImportFlowState = {
      phase: "done",
      outcome: { ...outcome, secrets: { requested: 0, requestId: null, sent: true } },
      reply: null,
    };
    expect(applyImportFlow(none, { type: "unlinked" })).toBe(none);
    expect(applyImportFlow(none, { type: "secrets_timeout" })).toBe(none);
  });

  it("l'import en cours interrompu par la perte du lien garde son issue à venir", () => {
    const importing = applyImportFlow(ready(), { type: "importing" });
    expect(applyImportFlow(importing, { type: "unlinked" })).toBe(importing);
  });
});
