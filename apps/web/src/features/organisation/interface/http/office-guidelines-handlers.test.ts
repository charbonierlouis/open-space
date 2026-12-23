import { describe, expect, it } from "vitest";
import type { Id } from "@open-space/shared/domain";
import type { IdGenerator } from "../../application/ports";
import * as handlers from "./handlers";
import { createHttpWorld } from "./testing/http-world";

// Consignes de bureau (#445) : `/api/offices/:officeId/guidelines`.

class UuidSequence implements IdGenerator {
  private counter = 0;
  newId(): Id {
    this.counter += 1;
    return `00000000-0000-4000-8000-${String(this.counter).padStart(12, "0")}`;
  }
}

const UNKNOWN = "20000000-0000-4000-8000-000000000000";

function call(path: string, method = "GET", body?: unknown) {
  return new Request(`http://localhost:3000${path}`, {
    method,
    headers: {
      host: "localhost:3000",
      ...(body === undefined ? {} : { "content-type": "application/json" }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const json = async (response: Response) => (await response.json()) as Record<string, any>;

async function setup() {
  const world = createHttpWorld({ ids: new UuidSequence() });
  const { deps } = world;
  const created = await handlers.createOffice(
    call("/api/offices", "POST", { name: "Tech", workingDirectory: "tech", seats: 3 }),
    deps,
  );
  const officeId = (await json(created)).office.id as Id;
  const path = `/api/offices/${officeId}/guidelines`;
  const add = (text: unknown, office: string = officeId) =>
    handlers.addOfficeGuideline(call(path, "POST", { text }), deps, { officeId: office });
  const revise = (guidelineId: string, text: unknown, office: string = officeId) =>
    handlers.reviseOfficeGuideline(call(`${path}/${guidelineId}`, "PATCH", { text }), deps, {
      officeId: office,
      guidelineId,
    });
  const remove = (guidelineId: string, office: string = officeId) =>
    handlers.removeOfficeGuideline(call(`${path}/${guidelineId}`, "DELETE"), deps, {
      officeId: office,
      guidelineId,
    });
  /** Bureaux de l'utilisateur connecté (le bureau du CEO, créé avec l'entreprise, compris). */
  const offices = async (): Promise<{ id: Id; kind: string; guidelines: unknown[] }[]> =>
    (await json(await handlers.listOffices(call("/api/offices"), deps))).offices;
  /** Consignes du bureau « Tech », relues par l'API. */
  const read = async () => (await offices()).find((office) => office.id === officeId)?.guidelines;
  return { world, deps, officeId, add, revise, remove, offices, read };
}

describe("consignes de bureau : routes", () => {
  it("un bureau neuf n'a aucune consigne", async () => {
    const { read } = await setup();
    expect(await read()).toEqual([]);
  });

  it("ajoute (201), modifie et supprime (200) : chaque réponse est le bureau à jour", async () => {
    const { officeId, add, revise, remove, read } = await setup();
    const added = await add("  Développement en TDD et DDD obligatoire ");
    expect(added.status).toBe(201);
    expect(added.headers.get("location")).toBe(`/api/offices/${officeId}`);
    const { office } = await json(added);
    expect(office).toMatchObject({ id: officeId, name: "Tech" });
    const [guideline] = office.guidelines;
    expect(guideline.text).toBe("Développement en TDD et DDD obligatoire");
    expect(await read()).toEqual([guideline]);

    const revised = await revise(guideline.id, "TDD obligatoire");
    expect(revised.status).toBe(200);
    expect((await json(revised)).office.guidelines).toEqual([
      { id: guideline.id, text: "TDD obligatoire" },
    ]);

    const removed = await remove(guideline.id);
    expect(removed.status).toBe(200);
    expect((await json(removed)).office.guidelines).toEqual([]);
    expect(await read()).toEqual([]);
  });

  it("422 avec le champ sur un texte vide ou trop long, 400 sur une forme inattendue", async () => {
    const { add, read } = await setup();
    for (const text of ["   ", "a".repeat(501)]) {
      const response = await add(text);
      expect(response.status).toBe(422);
      expect((await json(response)).error).toMatchObject({ code: "invalid", field: "text" });
    }
    expect((await add(12)).status).toBe(400);
    expect((await add(undefined)).status).toBe(400);
    expect(await read()).toEqual([]);
  });

  it("la 21e consigne est refusée (409)", async () => {
    const { add, read } = await setup();
    for (let index = 0; index < 20; index += 1) expect((await add("Règle")).status).toBe(201);
    const response = await add("De trop");
    expect(response.status).toBe(409);
    expect((await json(response)).error).toEqual({
      code: "guideline_limit_reached",
      message: "Limite de 20 consignes atteinte. Supprimez-en une pour en ajouter.",
    });
    expect(await read()).toHaveLength(20);
  });

  it("404 sur un bureau ou une consigne inconnus, identifiant illisible compris", async () => {
    const { add, revise, remove } = await setup();
    for (const response of [
      await add("X", UNKNOWN),
      await add("X", "pas-un-uuid"),
      await revise(UNKNOWN, "X"),
      await revise("pas-un-uuid", "X"),
      await revise(UNKNOWN, "X", "pas-un-uuid"),
      await remove(UNKNOWN),
      await remove("pas-un-uuid"),
      await remove(UNKNOWN, "pas-un-uuid"),
    ]) {
      expect(response.status).toBe(404);
    }
  });

  it("le bureau du CEO refuse l'ajout (409)", async () => {
    const { add, offices } = await setup();
    const ceo = (await offices()).find((office) => office.kind === "ceo");
    const response = await add("X", ceo?.id);
    expect(response.status).toBe(409);
    expect((await json(response)).error.code).toBe("ceo_office_locked");
  });

  it("une autre entreprise ne lit ni n'écrit les consignes (404), elles restent intactes", async () => {
    const { world, deps, officeId, add, revise, remove, read } = await setup();
    const [guideline] = (await json(await add("Secret maison"))).office.guidelines;
    world.currentUser.signIn("intrus");
    for (const response of [
      await handlers.getOffice(call(`/api/offices/${officeId}`), deps, { officeId }),
      await add("Intrusion"),
      await revise(guideline.id, "Intrusion"),
      await remove(guideline.id),
    ]) {
      expect(response.status).toBe(404);
      expect(await response.text()).not.toContain("Secret maison");
    }
    expect(await read()).toBeUndefined();
    world.currentUser.signIn("user-test");
    expect(await read()).toEqual([guideline]);
  });

  it("les ajouts comptent dans la limite de débit des créations", async () => {
    const { add } = await setup();
    let last = 201;
    for (let index = 0; index < 31; index += 1) last = (await add(" ")).status;
    expect(last).toBe(429);
  });

  it("l'équipe présentée au CEO ne contient pas les consignes", async () => {
    const { deps, officeId, add } = await setup();
    await add("Secret maison");
    await handlers.createAgent(
      call("/api/agents", "POST", {
        name: "Ada",
        role: "Dev",
        systemPrompt: "",
        capabilities: ["read"],
        model: "",
        appearance: { color: "#112233" },
        officeId,
      }),
      deps,
    );
    const response = await handlers.getCeoTeam(call("/api/ceo/team"), deps);
    expect(response.status).toBe(200);
    const body = await response.text();
    expect(body).toContain("Ada");
    expect(body).not.toContain("Secret maison");
  });
});
