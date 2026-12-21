import { describe, expect, it } from "vitest";
import { routineFixture, routineListingFixture } from "../../../testing/organisation-fixtures";
import type { CompanyApiFailure } from "../application/company-api";
import type { RoutineApi, RoutineRequest } from "../application/routine-api";
import { err, ok } from "../domain/result";
import { emptyRoutineForm, formFromRoutine, type RoutineFormContext } from "./routine-form-view";
import { saveRoutine, routineFailureMessage } from "./routine-save";

const NOW = Date.UTC(2026, 11, 10, 10, 0);
const context = (existing: RoutineFormContext["existing"] = null): RoutineFormContext => ({
  now: NOW,
  agents: [{ id: "agent-1", name: "Rose", role: "Développeuse", officeId: "office-1" }],
  ceoOfficeId: null,
  existing,
});
const values = () => ({
  ...emptyRoutineForm({ now: NOW, timeZone: "Europe/Paris", officeId: "office-1" }),
  title: "Rapport",
  description: "Prépare le rapport.",
  agentId: "agent-1",
});

/** Un port qui enregistre ses appels et répond ce qu'on lui dit. */
function recordingApi(reply: "ok" | CompanyApiFailure = "ok") {
  const calls: Array<{ call: string; id?: string; body?: unknown }> = [];
  const answer = () => (reply === "ok" ? ok(routineListingFixture()) : err(reply));
  const api = {
    create: async (body: RoutineRequest) => {
      calls.push({ call: "create", body });
      return answer();
    },
    update: async (id: string, body: unknown) => {
      calls.push({ call: "update", id, body });
      return answer();
    },
  } as unknown as RoutineApi;
  return { api, calls };
}

describe("saveRoutine : enregistrer la routine du formulaire", () => {
  it("crée la routine avec la demande validée par le domaine", async () => {
    const { api, calls } = recordingApi();
    const saved = await saveRoutine({ api, values: values(), context: context() });
    expect(saved.ok).toBe(true);
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({
      call: "create",
      body: {
        title: "Rapport",
        assignee: { kind: "agent", agentId: "agent-1" },
        schedule: { kind: "weekly", days: [1], time: { hour: 8, minute: 0 } },
        timeZone: "Europe/Paris",
      },
    });
  });

  it("n'appelle pas l'API quand le formulaire est refusé, et rend les erreurs par champ", async () => {
    const { api, calls } = recordingApi();
    const saved = await saveRoutine({
      api,
      values: { ...values(), title: "" },
      context: context(),
    });
    expect(calls).toEqual([]);
    expect(saved).toEqual({
      ok: false,
      error: {
        fields: { title: "Le titre doit contenir de 1 à 200 caractères." },
        summary: "Le titre doit contenir de 1 à 200 caractères.",
      },
    });
  });

  it("modifie en n'envoyant que ce qui a changé", async () => {
    const existing = routineFixture();
    const { api, calls } = recordingApi();
    await saveRoutine({
      api,
      values: { ...formFromRoutine(existing), title: "Nouveau titre" },
      context: context(existing),
    });
    expect(calls).toEqual([{ call: "update", id: "routine-1", body: { title: "Nouveau titre" } }]);
  });

  it("n'appelle pas l'API quand rien n'a changé", async () => {
    const existing = routineFixture();
    const { api, calls } = recordingApi();
    const saved = await saveRoutine({
      api,
      values: formFromRoutine(existing),
      context: context(existing),
    });
    expect(calls).toEqual([]);
    expect(saved.ok).toBe(true);
  });

  it("place un refus 422 du serveur sur le champ concerné", async () => {
    const { api } = recordingApi({
      kind: "rejected",
      code: "invalid",
      message: "Aucune exécution n'est prévue avant la date de fin.",
      field: "endsAt",
    });
    const saved = await saveRoutine({ api, values: values(), context: context() });
    expect(saved).toEqual({
      ok: false,
      error: {
        fields: { endsAt: "Aucune exécution n'est prévue avant la date de fin." },
        summary: "Aucune exécution n'est prévue avant la date de fin.",
      },
    });
  });

  it("un refus sans champ connu reste un message général", async () => {
    const { api } = recordingApi({
      kind: "rejected",
      code: "agent_not_in_office",
      message: "L'agent n'appartient pas à ce bureau.",
    });
    const saved = await saveRoutine({ api, values: values(), context: context() });
    expect(saved).toEqual({
      ok: false,
      error: {
        fields: {},
        summary: "L'agent n'appartient pas à ce bureau.",
      },
    });
  });

  it("un champ du serveur inconnu du formulaire devient un message général", async () => {
    const { api } = recordingApi({
      kind: "rejected",
      code: "invalid",
      message: "Limite.",
      field: "limit",
    });
    const saved = await saveRoutine({ api, values: values(), context: context() });
    expect(saved).toEqual({ ok: false, error: { fields: {}, summary: "Limite." } });
  });

  it("session expirée et service indisponible : un message clair", async () => {
    const expired = await saveRoutine({
      api: recordingApi({ kind: "unauthenticated" }).api,
      values: values(),
      context: context(),
    });
    expect(!expired.ok && expired.error.summary).toBe(
      "Votre session a expiré : reconnectez-vous pour enregistrer.",
    );
    const down = await saveRoutine({
      api: recordingApi({ kind: "unavailable" }).api,
      values: values(),
      context: context(),
    });
    expect(!down.ok && down.error.summary).toBe(
      "La routine n'a pas pu être enregistrée. Vérifiez la connexion et réessayez.",
    );
  });
});

describe("routineFailureMessage : les autres actions", () => {
  it("lit un refus, une session expirée ou une panne", () => {
    expect(
      routineFailureMessage({
        kind: "rejected",
        code: "not_found",
        message: "Routine introuvable.",
      }),
    ).toBe("Routine introuvable.");
    expect(routineFailureMessage({ kind: "unauthenticated" })).toBe(
      "Votre session a expiré : reconnectez-vous.",
    );
    expect(routineFailureMessage({ kind: "unavailable" })).toBe(
      "Le service ne répond pas. Réessayez dans un instant.",
    );
  });
});
