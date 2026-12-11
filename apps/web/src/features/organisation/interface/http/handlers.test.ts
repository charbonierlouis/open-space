import { describe, expect, it, vi } from "vitest";
import { CAPABILITY_TOOLS, type Id } from "@open-space/shared/domain";
import type { IdGenerator, OrganisationStore } from "../../application/ports";
import { toolPolicyFor } from "../../domain/tool-policy";
import { FakeClock } from "../../../../testing/fake-clock";
import { createHttpWorld } from "./testing/http-world";
import {
  agentFixture,
  officeFixture,
  taskFixture,
} from "../../../../testing/organisation-fixtures";
import type { OrganisationHttpDeps } from "./deps";
import * as handlers from "./handlers";

/** UUID séquentiels : les identifiants de chemin doivent être de vrais UUID. */
class UuidSequence implements IdGenerator {
  private counter = 0;
  newId(): Id {
    this.counter += 1;
    return `00000000-0000-4000-8000-${String(this.counter).padStart(12, "0")}`;
  }
}

const uuid = (n: number): Id => `10000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const UNKNOWN = "20000000-0000-4000-8000-000000000000";

function setup(options: { vercel?: boolean; store?: OrganisationStore } = {}) {
  const world = createHttpWorld({
    ids: new UuidSequence(),
    clock: new FakeClock(1_000),
    vercel: options.vercel,
    store: options.store,
  });
  const deps: OrganisationHttpDeps = world.deps;
  return { uow: world.uowFor(), deps, world };
}

function call(
  path: string,
  init: { method?: string; body?: unknown; headers?: Record<string, string> } = {},
) {
  const method = init.method ?? "GET";
  const hasBody = init.body !== undefined;
  return new Request(`http://localhost:3000${path}`, {
    method,
    headers: {
      host: "localhost:3000",
      ...(hasBody ? { "content-type": "application/json" } : {}),
      ...init.headers,
    },
    body: hasBody
      ? typeof init.body === "string"
        ? init.body
        : JSON.stringify(init.body)
      : undefined,
  });
}

const officeBody = { name: "Open Space", workingDirectory: "open-space", seats: 3 };
const agentBody = {
  name: "Ada",
  role: "Développeuse",
  systemPrompt: "",
  capabilities: ["read"],
  model: "",
  appearance: { color: "#112233" },
  officeId: null as Id | null,
};

/** Corps JSON de réponse, lu librement par les assertions (pas de type par route). */
async function json(response: Response) {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return (await response.json()) as Record<string, any>;
}

async function createOffice(deps: OrganisationHttpDeps, body: object = officeBody): Promise<Id> {
  const response = await handlers.createOffice(
    call("/api/offices", { method: "POST", body }),
    deps,
  );
  return (await json(response)).office.id;
}

async function createAgent(deps: OrganisationHttpDeps, officeId: Id | null): Promise<Id> {
  const response = await handlers.createAgent(
    call("/api/agents", { method: "POST", body: { ...agentBody, officeId } }),
    deps,
  );
  return (await json(response)).agent.id;
}

describe("garde appliquée à chaque handler", () => {
  it("répond 503 sur un déploiement Vercel", async () => {
    const { deps } = setup({ vercel: true });
    const response = await handlers.listOffices(call("/api/offices"), deps);
    expect(response.status).toBe(503);
  });

  it("refuse un hôte non local avant tout accès aux données", async () => {
    const { deps, uow } = setup();
    const response = await handlers.createOffice(
      call("/api/offices", { method: "POST", body: officeBody, headers: { host: "evil.example" } }),
      deps,
    );
    expect(response.status).toBe(403);
    expect(uow.snapshot().offices).toEqual([]);
  });

  it("refuse une écriture d'origine étrangère", async () => {
    const { deps, uow } = setup();
    const response = await handlers.createOffice(
      call("/api/offices", {
        method: "POST",
        body: officeBody,
        headers: { origin: "http://evil.example" },
      }),
      deps,
    );
    expect(response.status).toBe(403);
    expect((await json(response)).error.code).toBe("forbidden_origin");
    expect(uow.snapshot().offices).toEqual([]);
  });

  it("refuse une écriture sans JSON (415)", async () => {
    const { deps } = setup();
    const response = await handlers.createOffice(
      call("/api/offices", {
        method: "POST",
        body: "x",
        headers: { "content-type": "text/plain" },
      }),
      deps,
    );
    expect(response.status).toBe(415);
  });

  it("répond sans mise en cache, succès comme erreurs", async () => {
    const { deps } = setup();
    expect(
      (await handlers.listOffices(call("/api/offices"), deps)).headers.get("cache-control"),
    ).toBe("no-store");
    const missing = await handlers.getOffice(call(`/api/offices/${UNKNOWN}`), deps, {
      officeId: UNKNOWN,
    });
    expect(missing.headers.get("cache-control")).toBe("no-store");
  });

  it("répond 500 générique et journalise sans divulguer l'erreur interne", async () => {
    const failing: OrganisationStore = {
      forCompany: () => ({
        run: () => Promise.reject(new Error("connexion refusée postgres://secret@hote")),
      }),
    };
    const { deps } = setup({ store: failing });
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const response = await handlers.listOffices(call("/api/offices"), deps);
    expect(response.status).toBe(500);
    const text = JSON.stringify(await json(response));
    expect(text).toContain("internal_error");
    expect(text).not.toContain("secret");
    expect(log).toHaveBeenCalled();
    log.mockRestore();
  });
});

describe("bureaux", () => {
  it("liste vide puis le bureau ouvert", async () => {
    const { deps } = setup();
    expect(await json(await handlers.listOffices(call("/api/offices"), deps))).toEqual({
      offices: [],
    });
    await createOffice(deps);
    const body = await json(await handlers.listOffices(call("/api/offices"), deps));
    expect(body.offices).toHaveLength(1);
    expect(body.offices[0]).toMatchObject({ name: "Open Space", seats: 3, createdAt: 1_000 });
  });

  it("crée un bureau : 201, Location et corps", async () => {
    const { deps } = setup();
    const response = await handlers.createOffice(
      call("/api/offices", { method: "POST", body: officeBody }),
      deps,
    );
    expect(response.status).toBe(201);
    const { office } = await json(response);
    expect(response.headers.get("location")).toBe(`/api/offices/${office.id}`);
    expect(office).toMatchObject({ workingDirectory: "open-space", updatedAt: 1_000 });
  });

  it("refuse une règle métier en 422 avec le champ (le domaine seul décide)", async () => {
    const { deps } = setup();
    const response = await handlers.createOffice(
      call("/api/offices", { method: "POST", body: { ...officeBody, seats: 9 } }),
      deps,
    );
    expect(response.status).toBe(422);
    expect((await json(response)).error).toMatchObject({ code: "invalid", field: "seats" });
  });

  it("un projet fait d'espaces est enregistré comme « sans projet » (#138)", async () => {
    const { deps } = setup();
    const response = await handlers.createOffice(
      call("/api/offices", { method: "POST", body: { ...officeBody, workingDirectory: "   " } }),
      deps,
    );
    expect(response.status).toBe(201);
    expect((await json(response)).office.workingDirectory).toBe("");
  });

  it("enregistre le projet rogné (« ␣␣mon-projet » devient « mon-projet »)", async () => {
    const { deps } = setup();
    const response = await handlers.createOffice(
      call("/api/offices", {
        method: "POST",
        body: { ...officeBody, workingDirectory: "  mon-projet" },
      }),
      deps,
    );
    expect(response.status).toBe(201);
    expect((await json(response)).office).toMatchObject({ workingDirectory: "mon-projet" });
  });

  it.each([
    ["clé inconnue", { ...officeBody, extra: 1 }],
    ["champ manquant", { name: "A", seats: 3 }],
    ["mauvais type", { ...officeBody, seats: "3" }],
    ["corps non objet", [1]],
  ])("refuse la forme invalide en 400 : %s", async (_label, body) => {
    const { deps } = setup();
    const response = await handlers.createOffice(
      call("/api/offices", { method: "POST", body }),
      deps,
    );
    expect(response.status).toBe(400);
    expect((await json(response)).error.code).toBe("bad_request");
  });

  it("n'écho pas la valeur reçue dans l'erreur", async () => {
    const { deps } = setup();
    const response = await handlers.createOffice(
      call("/api/offices", { method: "POST", body: { ...officeBody, seats: "SECRET-VALEUR" } }),
      deps,
    );
    expect(JSON.stringify(await json(response))).not.toContain("SECRET-VALEUR");
  });

  it("refuse un JSON invalide en 400", async () => {
    const { deps } = setup();
    const response = await handlers.createOffice(
      call("/api/offices", { method: "POST", body: "{" }),
      deps,
    );
    expect(response.status).toBe(400);
  });

  it("lit un bureau ; un identifiant non UUID ou inconnu donne 404", async () => {
    const { deps } = setup();
    const id = await createOffice(deps);
    const found = await handlers.getOffice(call(`/api/offices/${id}`), deps, { officeId: id });
    expect((await json(found)).office.id).toBe(id);
    for (const bad of [UNKNOWN, "pas-un-uuid", "1; DROP TABLE offices"]) {
      const response = await handlers.getOffice(call(`/api/offices/${bad}`), deps, {
        officeId: bad,
      });
      expect(response.status).toBe(404);
      expect((await json(response)).error.code).toBe("not_found");
    }
  });

  describe("emplacement et ambiance", () => {
    const post = (deps: OrganisationHttpDeps, body: object) =>
      handlers.createOffice(call("/api/offices", { method: "POST", body }), deps);

    it("le premier bureau est à l'origine, ambiance par défaut (renvoyés par POST puis GET)", async () => {
      const { deps } = setup();
      const response = await post(deps, officeBody);
      expect(response.status).toBe(201);
      expect((await json(response)).office).toMatchObject({
        slot: { x: 0, y: 0 },
        ambiance: "light_wood",
      });
      const list = await json(await handlers.listOffices(call("/api/offices"), deps));
      expect(list.offices[0]).toMatchObject({ slot: { x: 0, y: 0 }, ambiance: "light_wood" });
    });

    it("sans slot : premier emplacement libre ; avec slot et ambiance : ils sont retenus", async () => {
      const { deps } = setup();
      await post(deps, officeBody);
      const auto = await json(await post(deps, officeBody));
      expect(auto.office.slot).toEqual({ x: 0, y: -1 });
      const third = await json(await post(deps, officeBody));
      expect(third.office.slot).toEqual({ x: -1, y: 0 });
      const chosen = await json(
        await post(deps, { ...officeBody, slot: { x: 1, y: 0 }, ambiance: "gaming" }),
      );
      expect(chosen.office).toMatchObject({ slot: { x: 1, y: 0 }, ambiance: "gaming" });
      const read = await json(
        await handlers.getOffice(call(`/api/offices/${chosen.office.id}`), deps, {
          officeId: chosen.office.id,
        }),
      );
      expect(read.office).toMatchObject({ slot: { x: 1, y: 0 }, ambiance: "gaming" });
    });

    it("emplacement déjà pris : 409 slot_taken avec un message clair", async () => {
      const { deps, uow } = setup();
      await post(deps, officeBody);
      const response = await post(deps, { ...officeBody, slot: { x: 0, y: 0 } });
      expect(response.status).toBe(409);
      const { error } = await json(response);
      expect(error.code).toBe("slot_taken");
      expect(error.message).toMatch(/emplacement/);
      expect(uow.snapshot().offices).toHaveLength(1);
    });

    it("emplacement non voisin : 422 slot_not_adjacent avec un message clair", async () => {
      const { deps, uow } = setup();
      await post(deps, officeBody);
      const response = await post(deps, { ...officeBody, slot: { x: 4, y: 4 } });
      expect(response.status).toBe(422);
      const { error } = await json(response);
      expect(error.code).toBe("slot_not_adjacent");
      expect(error.message).toMatch(/voisin|côté/);
      expect(uow.snapshot().offices).toHaveLength(1);
    });

    it("emplacement hors de l'étage : 422 invalid (champ slot) ; ambiance inconnue : 422 (champ ambiance)", async () => {
      const { deps } = setup();
      await post(deps, officeBody);
      const outside = await post(deps, { ...officeBody, slot: { x: 51, y: 0 } });
      expect(outside.status).toBe(422);
      expect((await json(outside)).error).toMatchObject({ code: "invalid", field: "slot" });
      const unknown = await post(deps, { ...officeBody, ambiance: "marbre" });
      expect(unknown.status).toBe(422);
      expect((await json(unknown)).error).toMatchObject({ code: "invalid", field: "ambiance" });
    });

    it.each([
      ["slot incomplet", { slot: { x: 1 } }],
      ["slot de mauvais type", { slot: { x: "1", y: 0 } }],
      ["slot avec clé inconnue", { slot: { x: 1, y: 0, z: 2 } }],
      ["ambiance de mauvais type", { ambiance: 3 }],
    ])("refuse la forme invalide en 400 : %s", async (_label, extra) => {
      const { deps } = setup();
      const response = await post(deps, { ...officeBody, ...extra });
      expect(response.status).toBe(400);
    });

    it("PATCH : l'ambiance est modifiable, le slot est refusé (déplacement hors périmètre, 400)", async () => {
      const { deps } = setup();
      const id = await createOffice(deps);
      const changed = await handlers.updateOffice(
        call(`/api/offices/${id}`, { method: "PATCH", body: { ambiance: "carpet" } }),
        deps,
        { officeId: id },
      );
      expect(changed.status).toBe(200);
      expect((await json(changed)).office).toMatchObject({
        ambiance: "carpet",
        slot: { x: 0, y: 0 },
      });
      const moved = await handlers.updateOffice(
        call(`/api/offices/${id}`, { method: "PATCH", body: { slot: { x: 1, y: 0 } } }),
        deps,
        { officeId: id },
      );
      expect(moved.status).toBe(400);
    });

    it("PATCH : choisir le projet d'un bureau sans projet (#138)", async () => {
      const { deps } = setup();
      const created = await handlers.createOffice(
        call("/api/offices", {
          method: "POST",
          body: { name: "Sans projet", workingDirectory: "", seats: 3 },
        }),
        deps,
      );
      expect(created.status).toBe(201);
      const { office } = await json(created);
      const id = office.id;
      expect(office.workingDirectory).toBe("");
      const chosen = await handlers.updateOffice(
        call(`/api/offices/${id}`, { method: "PATCH", body: { workingDirectory: "boutique" } }),
        deps,
        { officeId: id },
      );
      expect(chosen.status).toBe(200);
      expect((await json(chosen)).office.workingDirectory).toBe("boutique");
    });

    it("GET /api/offices/free-slots : l'origine sur un étage vide, puis les voisins libres", async () => {
      const { deps } = setup();
      const empty = await handlers.listFreeSlots(call("/api/offices/free-slots"), deps);
      expect(empty.status).toBe(200);
      expect(empty.headers.get("cache-control")).toBe("no-store");
      expect(await json(empty)).toEqual({ slots: [{ x: 0, y: 0 }] });
      await post(deps, officeBody);
      expect(
        await json(await handlers.listFreeSlots(call("/api/offices/free-slots"), deps)),
      ).toEqual({
        slots: [
          { x: 0, y: -1 },
          { x: -1, y: 0 },
          { x: 1, y: 0 },
          { x: 0, y: 1 },
        ],
      });
    });

    it("GET /api/offices/free-slots passe par la garde d'accès", async () => {
      const { deps } = setup({ vercel: true });
      expect((await handlers.listFreeSlots(call("/api/offices/free-slots"), deps)).status).toBe(
        503,
      );
    });
  });

  it("met à jour un sous-ensemble de champs", async () => {
    const { deps } = setup();
    const id = await createOffice(deps);
    const response = await handlers.updateOffice(
      call(`/api/offices/${id}`, { method: "PATCH", body: { name: "Annexe", seats: 5 } }),
      deps,
      { officeId: id },
    );
    expect(response.status).toBe(200);
    expect((await json(response)).office).toMatchObject({
      name: "Annexe",
      seats: 5,
      workingDirectory: "open-space",
    });
  });

  it("refuse un PATCH vide ou avec clé inconnue (400), un bureau inconnu (404)", async () => {
    const { deps } = setup();
    const id = await createOffice(deps);
    for (const body of [{}, { id: "x" }]) {
      const response = await handlers.updateOffice(
        call(`/api/offices/${id}`, { method: "PATCH", body }),
        deps,
        { officeId: id },
      );
      expect(response.status).toBe(400);
    }
    const missing = await handlers.updateOffice(
      call(`/api/offices/${UNKNOWN}`, { method: "PATCH", body: { name: "A" } }),
      deps,
      { officeId: UNKNOWN },
    );
    expect(missing.status).toBe(404);
  });

  it("ferme un bureau vide (204, sans corps) et refuse un bureau occupé (409)", async () => {
    const { deps } = setup();
    const busy = await createOffice(deps);
    await createAgent(deps, busy);
    const refused = await handlers.deleteOffice(
      call(`/api/offices/${busy}`, { method: "DELETE" }),
      deps,
      { officeId: busy },
    );
    expect(refused.status).toBe(409);
    expect((await json(refused)).error.code).toBe("office_not_empty");

    const empty = await createOffice(deps);
    const closed = await handlers.deleteOffice(
      call(`/api/offices/${empty}`, { method: "DELETE" }),
      deps,
      { officeId: empty },
    );
    expect(closed.status).toBe(204);
    expect(await closed.text()).toBe("");
  });
});

describe("agents", () => {
  it("recrute un agent (201) puis le lit et le liste par bureau", async () => {
    const { deps } = setup();
    const officeId = await createOffice(deps);
    const response = await handlers.createAgent(
      call("/api/agents", { method: "POST", body: { ...agentBody, officeId } }),
      deps,
    );
    expect(response.status).toBe(201);
    const { agent } = await json(response);
    expect(response.headers.get("location")).toBe(`/api/agents/${agent.id}`);
    expect(agent).toMatchObject({
      officeId,
      allowedTools: toolPolicyFor(["read"]).allowedTools,
      requestableTools: [],
      toolApproval: "auto_read_only",
      appearance: { color: "#112233" },
    });

    const one = await handlers.getAgent(call(`/api/agents/${agent.id}`), deps, {
      agentId: agent.id,
    });
    expect((await json(one)).agent.id).toBe(agent.id);
    const list = await handlers.listAgents(call(`/api/agents?officeId=${officeId}`), deps);
    expect((await json(list)).agents).toHaveLength(1);
  });

  it("filtre les agents sans bureau avec officeId=none ; officeId invalide : 400", async () => {
    const { deps } = setup();
    const officeId = await createOffice(deps);
    await createAgent(deps, officeId);
    const free = await createAgent(deps, null);
    const none = await json(await handlers.listAgents(call("/api/agents?officeId=none"), deps));
    expect(none.agents.map((a: { id: string }) => a.id)).toEqual([free]);
    const all = await json(await handlers.listAgents(call("/api/agents"), deps));
    expect(all.agents).toHaveLength(2);
    expect((await handlers.listAgents(call("/api/agents?officeId=abc"), deps)).status).toBe(400);
  });

  it("traduit les erreurs du domaine : bureau inconnu 422, bureau plein 409, champ invalide 422", async () => {
    const { deps } = setup();
    const unknown = await handlers.createAgent(
      call("/api/agents", { method: "POST", body: { ...agentBody, officeId: UNKNOWN } }),
      deps,
    );
    expect(unknown.status).toBe(422);
    expect((await json(unknown)).error).toMatchObject({
      code: "unknown_reference",
      field: "officeId",
    });

    const officeId = await createOffice(deps);
    for (let i = 0; i < 3; i += 1) await createAgent(deps, officeId);
    const full = await handlers.createAgent(
      call("/api/agents", { method: "POST", body: { ...agentBody, officeId } }),
      deps,
    );
    expect(full.status).toBe(409);
    expect((await json(full)).error.code).toBe("office_full");

  });

  it("crée toujours un agent restreint, politique calculée par toolPolicyFor (#187)", async () => {
    const { deps } = setup();
    for (const capabilities of [["read"], ["read", "edit", "commands"], ["web"]]) {
      const response = await handlers.createAgent(
        call("/api/agents", { method: "POST", body: { ...agentBody, capabilities } }),
        deps,
      );
      expect(response.status).toBe(201);
      const { agent } = await json(response);
      expect(agent).toMatchObject(toolPolicyFor(capabilities as never));
      expect(agent.requestableTools).toBeDefined();
    }
  });

  it("refuse une création sans capacités : absentes (400), vides, inconnues ou en double (422)", async () => {
    const { deps } = setup();
    const { capabilities: _omitted, ...withoutCapabilities } = agentBody;
    const absent = await handlers.createAgent(
      call("/api/agents", { method: "POST", body: withoutCapabilities }),
      deps,
    );
    expect(absent.status).toBe(400);
    for (const capabilities of [[], ["teleport"], ["read", "read"]]) {
      const response = await handlers.createAgent(
        call("/api/agents", { method: "POST", body: { ...agentBody, capabilities } }),
        deps,
      );
      expect(response.status).toBe(422);
      expect((await json(response)).error.field).toBe("capabilities");
    }
    const all = await json(await handlers.listAgents(call("/api/agents"), deps));
    expect(all.agents).toEqual([]);
  });

  it("refuse des listes d'outils ou une politique brutes à la création (400), sans créer d'agent", async () => {
    const { deps } = setup();
    for (const extra of [
      { allowedTools: ["Bash"] },
      { requestableTools: [] },
      { requestableTools: ["Edit", "Bash"] },
      { toolApproval: "auto_read_only" },
    ]) {
      const response = await handlers.createAgent(
        call("/api/agents", { method: "POST", body: { ...agentBody, ...extra } }),
        deps,
      );
      expect(response.status).toBe(400);
    }
    const all = await json(await handlers.listAgents(call("/api/agents"), deps));
    expect(all.agents).toEqual([]);
  });

  it("refuse au PATCH toute liste d'outils brute (400) : l'agent reste intact (#187)", async () => {
    const { deps } = setup();
    const id = await createAgent(deps, null);
    const before = await json(
      await handlers.getAgent(call(`/api/agents/${id}`), deps, { agentId: id }),
    );
    for (const body of [
      { allowedTools: ["Bash"] },
      { requestableTools: ["Edit", "Bash"] },
      { requestableTools: [] },
      { name: "Grace", allowedTools: ["Bash"] },
    ]) {
      const response = await handlers.updateAgent(
        call(`/api/agents/${id}`, { method: "PATCH", body }),
        deps,
        { agentId: id },
      );
      expect(response.status).toBe(400);
    }
    const after = await json(
      await handlers.getAgent(call(`/api/agents/${id}`), deps, { agentId: id }),
    );
    expect(after.agent).toEqual(before.agent);
  });

  it("refuse en 422 de changer la politique d'un agent restreint ; la même valeur passe (no-op)", async () => {
    const { deps } = setup();
    const id = await createAgent(deps, null);
    const refused = await handlers.updateAgent(
      call(`/api/agents/${id}`, { method: "PATCH", body: { toolApproval: "ask_always" } }),
      deps,
      { agentId: id },
    );
    expect(refused.status).toBe(422);
    expect((await json(refused)).error).toMatchObject({ code: "invalid", field: "toolApproval" });
    const same = await handlers.updateAgent(
      call(`/api/agents/${id}`, {
        method: "PATCH",
        body: { toolApproval: "auto_read_only", name: "Grace" },
      }),
      deps,
      { agentId: id },
    );
    expect(same.status).toBe(200);
    expect((await json(same)).agent).toMatchObject({
      name: "Grace",
      toolApproval: "auto_read_only",
      requestableTools: [],
    });
  });

  it("change la politique d'un agent non restreint (d'avant #69) au PATCH", async () => {
    const { deps, uow } = setup();
    const id = uuid(30);
    await uow.run(async (tx) => {
      await tx.agents.save(agentFixture({ id, officeId: null, toolApproval: "auto_read_only" }));
    });
    const response = await handlers.updateAgent(
      call(`/api/agents/${id}`, { method: "PATCH", body: { toolApproval: "ask_always" } }),
      deps,
      { agentId: id },
    );
    expect(response.status).toBe(200);
    expect((await json(response)).agent.toolApproval).toBe("ask_always");
  });

  it("refuse une forme invalide : clé inconnue, appearance incomplète (400)", async () => {
    const { deps } = setup();
    for (const body of [
      { ...agentBody, admin: true },
      { ...agentBody, appearance: {} },
    ]) {
      const response = await handlers.createAgent(
        call("/api/agents", { method: "POST", body }),
        deps,
      );
      expect(response.status).toBe(400);
    }
  });

  it("modifie la configuration (PATCH) ; officeId présent déplace l'agent", async () => {
    const { deps } = setup();
    const first = await createOffice(deps);
    const second = await createOffice(deps, { ...officeBody, name: "Annexe" });
    const id = await createAgent(deps, first);
    const renamed = await handlers.updateAgent(
      call(`/api/agents/${id}`, { method: "PATCH", body: { name: "Grace" } }),
      deps,
      { agentId: id },
    );
    expect((await json(renamed)).agent).toMatchObject({ name: "Grace", officeId: first });
    const moved = await handlers.updateAgent(
      call(`/api/agents/${id}`, { method: "PATCH", body: { officeId: second } }),
      deps,
      { agentId: id },
    );
    expect((await json(moved)).agent.officeId).toBe(second);
    const both = await handlers.updateAgent(
      call(`/api/agents/${id}`, { method: "PATCH", body: { role: "Chef", officeId: null } }),
      deps,
      { agentId: id },
    );
    expect((await json(both)).agent).toMatchObject({ role: "Chef", officeId: null });
  });

  it("PATCH agent atomique : un déplacement refusé (bureau plein) n'applique pas la configuration", async () => {
    const { deps } = setup();
    const full = await createOffice(deps, { ...officeBody, name: "Plein", seats: 3 });
    for (let i = 0; i < 3; i += 1) await createAgent(deps, full);
    const first = await createOffice(deps);
    const id = await createAgent(deps, first);
    const response = await handlers.updateAgent(
      call(`/api/agents/${id}`, { method: "PATCH", body: { name: "Grace", officeId: full } }),
      deps,
      { agentId: id },
    );
    expect(response.status).toBe(409);
    expect((await json(response)).error.code).toBe("office_full");
    const after = await json(
      await handlers.getAgent(call(`/api/agents/${id}`), deps, { agentId: id }),
    );
    expect(after.agent).toMatchObject({ name: "Ada", officeId: first });
  });

  it("modèle de l'agent (#125) : alias et modèle par défaut acceptés au PATCH", async () => {
    const { deps } = setup();
    const id = await createAgent(deps, null);
    for (const model of ["opus", "", "haiku"]) {
      const response = await handlers.updateAgent(
        call(`/api/agents/${id}`, { method: "PATCH", body: { model } }),
        deps,
        { agentId: id },
      );
      expect(response.status).toBe(200);
      expect((await json(response)).agent.model).toBe(model);
    }
  });

  it("modèle de l'agent (#125) : un identifiant complet est refusé en 422, à la création comme au PATCH", async () => {
    const { deps } = setup();
    const id = await createAgent(deps, null);
    const patch = await handlers.updateAgent(
      call(`/api/agents/${id}`, { method: "PATCH", body: { model: "modele-hors-liste" } }),
      deps,
      { agentId: id },
    );
    expect(patch.status).toBe(422);
    expect((await json(patch)).error.field).toBe("model");
    const post = await handlers.createAgent(
      call("/api/agents", { method: "POST", body: { ...agentBody, model: "modele-hors-liste" } }),
      deps,
    );
    expect(post.status).toBe(422);
    expect((await json(post)).error.field).toBe("model");
    const after = await json(
      await handlers.getAgent(call(`/api/agents/${id}`), deps, { agentId: id }),
    );
    expect(after.agent.model).toBe("");
  });

  it("refuse un PATCH vide (400) et un agent inconnu (404)", async () => {
    const { deps } = setup();
    const id = await createAgent(deps, null);
    expect(
      (
        await handlers.updateAgent(call(`/api/agents/${id}`, { method: "PATCH", body: {} }), deps, {
          agentId: id,
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await handlers.updateAgent(
          call(`/api/agents/${UNKNOWN}`, { method: "PATCH", body: { name: "A" } }),
          deps,
          { agentId: UNKNOWN },
        )
      ).status,
    ).toBe(404);
  });

  it("congédie un agent (204), refuse s'il a des tâches ouvertes (409)", async () => {
    const { deps } = setup();
    const officeId = await createOffice(deps);
    const busy = await createAgent(deps, officeId);
    await handlers.createTask(
      call("/api/tasks", {
        method: "POST",
        body: { officeId, title: "Écrire", description: "", agentId: busy },
      }),
      deps,
    );
    const refused = await handlers.deleteAgent(
      call(`/api/agents/${busy}`, { method: "DELETE" }),
      deps,
      { agentId: busy },
    );
    expect(refused.status).toBe(409);
    expect((await json(refused)).error.code).toBe("agent_has_open_tasks");
    const free = await createAgent(deps, officeId);
    const done = await handlers.deleteAgent(
      call(`/api/agents/${free}`, { method: "DELETE" }),
      deps,
      { agentId: free },
    );
    expect(done.status).toBe(204);
  });
});

describe("tâches", () => {
  async function office(deps: OrganisationHttpDeps) {
    const officeId = await createOffice(deps);
    const agentId = await createAgent(deps, officeId);
    return { officeId, agentId };
  }
  const newTask = (deps: OrganisationHttpDeps, body: object) =>
    handlers.createTask(call("/api/tasks", { method: "POST", body }), deps);

  it("crée une tâche sans agent dans le backlog (201) : elle ne démarre aucune session", async () => {
    const { deps } = setup();
    const { officeId } = await office(deps);
    const response = await newTask(deps, { officeId, title: "Idée", description: "" });
    expect(response.status).toBe(201);
    expect((await json(response)).task).toMatchObject({
      status: "backlog",
      agentId: null,
      feedback: null,
    });
    const dispatched = await handlers.dispatchTasks(
      call("/api/tasks/dispatch", { method: "POST", body: { capacity: 4 } }),
      deps,
    );
    expect((await json(dispatched)).assignments).toEqual([]);
  });

  it("crée une tâche (201), éventuellement affectée, et la relit", async () => {
    const { deps } = setup();
    const { officeId, agentId } = await office(deps);
    const response = await newTask(deps, {
      officeId,
      title: "Écrire",
      description: "Détails",
      agentId,
    });
    expect(response.status).toBe(201);
    const { task } = await json(response);
    expect(response.headers.get("location")).toBe(`/api/tasks/${task.id}`);
    expect(task).toMatchObject({
      status: "todo",
      agentId,
      result: null,
      failure: null,
      usage: null,
    });
    const read = await handlers.getTask(call(`/api/tasks/${task.id}`), deps, { taskId: task.id });
    expect((await json(read)).task.title).toBe("Écrire");
  });

  it("traduit les refus du domaine : titre vide 422, bureau inconnu 422, agent d'un autre bureau 422", async () => {
    const { deps } = setup();
    const { officeId } = await office(deps);
    const other = await createOffice(deps, { ...officeBody, name: "Autre" });
    const foreign = await createAgent(deps, other);
    const empty = await newTask(deps, { officeId, title: "  ", description: "" });
    expect(empty.status).toBe(422);
    expect((await json(empty)).error.field).toBe("title");
    expect((await newTask(deps, { officeId: UNKNOWN, title: "T", description: "" })).status).toBe(
      422,
    );
    const misplaced = await newTask(deps, {
      officeId,
      title: "T",
      description: "",
      agentId: foreign,
    });
    expect(misplaced.status).toBe(422);
    expect((await json(misplaced)).error.code).toBe("agent_not_in_office");
  });

  it("refuse une forme invalide (400) : officeId non UUID, description absente", async () => {
    const { deps } = setup();
    expect((await newTask(deps, { officeId: "abc", title: "T", description: "" })).status).toBe(
      400,
    );
    const { officeId } = await office(deps);
    expect((await newTask(deps, { officeId, title: "T" })).status).toBe(400);
  });

  it("liste avec filtres officeId, agentId et status ; filtre invalide : 400", async () => {
    const { deps } = setup();
    const { officeId, agentId } = await office(deps);
    await newTask(deps, { officeId, title: "A", description: "", agentId });
    await newTask(deps, { officeId, title: "B", description: "" });
    const count = async (query: string) =>
      (await json(await handlers.listTasks(call(`/api/tasks${query}`), deps))).tasks.length;
    expect(await count("")).toBe(2);
    expect(await count(`?agentId=${agentId}`)).toBe(1);
    expect(await count(`?officeId=${officeId}&status=todo`)).toBe(1);
    expect(await count(`?officeId=${officeId}&status=backlog`)).toBe(1);
    expect(await count("?status=review")).toBe(0);
    for (const bad of ["?status=bizarre", "?officeId=x", "?agentId=x", "?inconnu=1"]) {
      expect((await handlers.listTasks(call(`/api/tasks${bad}`), deps)).status).toBe(400);
    }
  });

  it("pagine GET /api/tasks avec limit et offset ; limit hors bornes : 422, mal formé : 400", async () => {
    const { deps } = setup();
    const { officeId } = await office(deps);
    for (const title of ["A", "B", "C"]) await newTask(deps, { officeId, title, description: "" });
    const page = async (query: string) =>
      json(await handlers.listTasks(call(`/api/tasks${query}`), deps));
    const first = await page("?limit=2");
    expect(first.tasks.map((t: { title: string }) => t.title)).toEqual(["A", "B"]);
    expect(first.nextOffset).toBe(2);
    const second = await page("?limit=2&offset=2");
    expect(second.tasks.map((t: { title: string }) => t.title)).toEqual(["C"]);
    expect(second.nextOffset).toBeNull();
    for (const bad of ["?limit=0", "?limit=201"]) {
      expect((await handlers.listTasks(call(`/api/tasks${bad}`), deps)).status).toBe(422);
    }
    for (const bad of ["?limit=abc", "?offset=-1", "?offset=x"]) {
      expect((await handlers.listTasks(call(`/api/tasks${bad}`), deps)).status).toBe(400);
    }
  });

  it("modifie titre et description, affecte puis désaffecte (agentId: null)", async () => {
    const { deps } = setup();
    const { officeId, agentId } = await office(deps);
    const id = (await json(await newTask(deps, { officeId, title: "A", description: "" }))).task.id;
    const patch = (body: object) =>
      handlers.updateTask(call(`/api/tasks/${id}`, { method: "PATCH", body }), deps, {
        taskId: id,
      });
    expect((await json(await patch({ title: "Nouveau" }))).task.title).toBe("Nouveau");
    expect((await json(await patch({ agentId }))).task.agentId).toBe(agentId);
    expect((await json(await patch({ agentId: null }))).task.agentId).toBeNull();
    const both = await json(await patch({ description: "D", agentId }));
    expect(both.task).toMatchObject({ description: "D", agentId });
    expect((await patch({})).status).toBe(400);
  });

  it("PATCH tâche atomique : une affectation refusée (autre bureau) n'applique pas le titre", async () => {
    const { deps } = setup();
    const { officeId } = await office(deps);
    const otherOffice = await createOffice(deps, { ...officeBody, name: "Annexe" });
    const foreign = await createAgent(deps, otherOffice);
    const id = (await json(await newTask(deps, { officeId, title: "A", description: "" }))).task.id;
    const response = await handlers.updateTask(
      call(`/api/tasks/${id}`, { method: "PATCH", body: { title: "Nouveau", agentId: foreign } }),
      deps,
      { taskId: id },
    );
    expect(response.status).toBe(422);
    expect((await json(response)).error.code).toBe("agent_not_in_office");
    const after = await json(
      await handlers.getTask(call(`/api/tasks/${id}`), deps, { taskId: id }),
    );
    expect(after.task).toMatchObject({ title: "A", agentId: null });
  });

  it("modifie le titre d'une tâche du backlog, puis l'affecte (à faire) et la désaffecte (backlog)", async () => {
    const { deps } = setup();
    const { officeId, agentId } = await office(deps);
    const id = (await json(await newTask(deps, { officeId, title: "A", description: "" }))).task.id;
    const patch = async (body: object) =>
      json(
        await handlers.updateTask(call(`/api/tasks/${id}`, { method: "PATCH", body }), deps, {
          taskId: id,
        }),
      );
    expect((await patch({ title: "Neuf" })).task).toMatchObject({
      title: "Neuf",
      status: "backlog",
    });
    expect((await patch({ agentId })).task).toMatchObject({ status: "todo", agentId });
    expect((await patch({ agentId: null })).task).toMatchObject({
      status: "backlog",
      agentId: null,
    });
  });

  it("refuse de retirer l'agent d'une tâche en cours (409 task_in_progress) ou réservée (409 task_claimed)", async () => {
    const { deps, uow } = setup();
    await uow.run(async (tx) => {
      await tx.offices.save(officeFixture({ id: uuid(1) }));
      await tx.agents.save(agentFixture({ id: uuid(3), officeId: uuid(1) }));
      await tx.tasks.save(
        taskFixture({ id: uuid(2), officeId: uuid(1), agentId: uuid(3), status: "in_progress" }),
      );
      await tx.tasks.save(
        taskFixture({
          id: uuid(4),
          officeId: uuid(1),
          agentId: uuid(3),
          status: "todo",
          attempt: { id: uuid(5), claimedAt: 1_000 },
        }),
      );
    });
    const unassign = (id: string) =>
      handlers.updateTask(
        call(`/api/tasks/${id}`, { method: "PATCH", body: { agentId: null } }),
        deps,
        { taskId: id },
      );
    const running = await unassign(uuid(2));
    expect(running.status).toBe(409);
    expect((await json(running)).error).toMatchObject({
      code: "task_in_progress",
      message: expect.stringMatching(/en cours/),
    });
    const claimed = await unassign(uuid(4));
    expect(claimed.status).toBe(409);
    expect((await json(claimed)).error.code).toBe("task_claimed");
  });

  it("refuse de modifier une tâche qui n'est plus à faire (409)", async () => {
    const { deps, uow } = setup();
    await uow.run(async (tx) => {
      await tx.offices.save(officeFixture({ id: uuid(1) }));
      await tx.tasks.save(
        taskFixture({ id: uuid(2), officeId: uuid(1), agentId: null, status: "review" }),
      );
    });
    const response = await handlers.updateTask(
      call(`/api/tasks/${uuid(2)}`, { method: "PATCH", body: { title: "X" } }),
      deps,
      { taskId: uuid(2) },
    );
    expect(response.status).toBe(409);
    expect((await json(response)).error.code).toBe("task_not_editable");
  });

  it("supprime une tâche (204) ; inconnue : 404", async () => {
    const { deps } = setup();
    const { officeId } = await office(deps);
    const id = (await json(await newTask(deps, { officeId, title: "A", description: "" }))).task.id;
    expect(
      (
        await handlers.deleteTask(call(`/api/tasks/${id}`, { method: "DELETE" }), deps, {
          taskId: id,
        })
      ).status,
    ).toBe(204);
    expect(
      (
        await handlers.deleteTask(call(`/api/tasks/${id}`, { method: "DELETE" }), deps, {
          taskId: id,
        })
      ).status,
    ).toBe(404);
  });

  describe("transitions", () => {
    async function reviewTask() {
      const { deps, uow } = setup();
      await uow.run(async (tx) => {
        await tx.offices.save(officeFixture({ id: uuid(1) }));
        await tx.agents.save(agentFixture({ id: uuid(3), officeId: uuid(1) }));
        await tx.tasks.save(
          taskFixture({
            id: uuid(2),
            officeId: uuid(1),
            agentId: uuid(3),
            status: "review",
            result: "fait",
          }),
        );
      });
      return { deps, uow };
    }
    const transition = (deps: OrganisationHttpDeps, body: unknown, id = uuid(2)) =>
      handlers.transitionTask(
        call(`/api/tasks/${id}/transitions`, { method: "POST", body }),
        deps,
        { taskId: id },
      );

    it("approuve une tâche en revue", async () => {
      const { deps } = await reviewTask();
      const response = await transition(deps, { action: "approve" });
      expect(response.status).toBe(200);
      expect((await json(response)).task.status).toBe("done");
    });

    it("renvoie une tâche en revue à faire (rework)", async () => {
      const { deps } = await reviewTask();
      expect((await json(await transition(deps, { action: "rework" }))).task.status).toBe("todo");
    });

    it("rework avec un retour : il est renvoyé et conservé ; il s'efface à la validation", async () => {
      const { deps } = await reviewTask();
      const reworked = await transition(deps, { action: "rework", feedback: "Plus de tests." });
      expect(reworked.status).toBe(200);
      expect((await json(reworked)).task).toMatchObject({
        status: "todo",
        feedback: "Plus de tests.",
        result: "fait",
        reviewedResult: "fait",
      });
    });

    it("rework avec un retour trop long : 422 invalid (feedback)", async () => {
      const { deps } = await reviewTask();
      const response = await transition(deps, { action: "rework", feedback: "x".repeat(2001) });
      expect(response.status).toBe(422);
      expect((await json(response)).error).toMatchObject({ code: "invalid", field: "feedback" });
    });

    it("le retour n'est accepté que pour rework, et doit être un texte (400)", async () => {
      const { deps } = await reviewTask();
      expect((await transition(deps, { action: "approve", feedback: "x" })).status).toBe(400);
      expect((await transition(deps, { action: "rework", feedback: 3 })).status).toBe(400);
      expect((await transition(deps, { action: "rework", feedback: null })).status).toBe(400);
    });

    it("approve efface le retour d'un rework précédent", async () => {
      const { deps, uow } = await reviewTask();
      await uow.run(async (tx) => {
        const task = await tx.tasks.get(uuid(2));
        if (!task) throw new Error("tâche attendue");
        await tx.tasks.save({ ...task, feedback: "Ancien" });
      });
      expect((await json(await transition(deps, { action: "approve" }))).task).toMatchObject({
        status: "done",
        feedback: null,
      });
    });

    it("refuse approve et rework sur une tâche du backlog (409 invalid_transition, message clair)", async () => {
      const { deps, uow } = await reviewTask();
      await uow.run(async (tx) => {
        const task = await tx.tasks.get(uuid(2));
        if (!task) throw new Error("tâche attendue");
        await tx.tasks.save({ ...task, status: "backlog", agentId: null });
      });
      for (const action of ["approve", "rework", "reset", "retry"]) {
        const response = await transition(deps, { action });
        expect(response.status).toBe(409);
        expect((await json(response)).error).toMatchObject({
          code: "invalid_transition",
          message: expect.stringMatching(/backlog/i),
        });
      }
    });

    it("rework d'une tâche dont l'agent a quitté le bureau : elle retourne dans le backlog", async () => {
      const { deps, uow } = await reviewTask();
      await uow.run(async (tx) => {
        await tx.offices.save(officeFixture({ id: uuid(9), slot: { x: 1, y: 0 } }));
        const agent = await tx.agents.get(uuid(3));
        if (!agent) throw new Error("agent attendu");
        await tx.agents.save({ ...agent, officeId: uuid(9) });
      });
      expect((await json(await transition(deps, { action: "rework" }))).task).toMatchObject({
        status: "backlog",
        agentId: null,
      });
    });

    it("relance (retry) une tâche en échec : le motif est effacé", async () => {
      const { deps, uow } = await reviewTask();
      await uow.run(async (tx) => {
        const task = await tx.tasks.get(uuid(2));
        if (!task) throw new Error("tâche attendue");
        await tx.tasks.save({
          ...task,
          status: "todo",
          failure: { kind: "lost", message: "perdue" },
        });
      });
      const response = await transition(deps, { action: "retry" });
      expect(response.status).toBe(200);
      expect((await json(response)).task).toMatchObject({ status: "todo", failure: null });
    });

    it("refuse retry sans motif bloquant (409 invalid_transition)", async () => {
      const { deps } = await reviewTask();
      const response = await transition(deps, { action: "retry" });
      expect(response.status).toBe(409);
    });

    it("refuse une transition hors de sa ligne (409 invalid_transition)", async () => {
      const { deps } = await reviewTask();
      await transition(deps, { action: "approve" });
      const again = await transition(deps, { action: "approve" });
      expect(again.status).toBe(409);
      expect((await json(again)).error.code).toBe("invalid_transition");
    });

    it("refuse une action inconnue ou une clé en trop (400), une tâche inconnue (404)", async () => {
      const { deps } = await reviewTask();
      expect((await transition(deps, { action: "start" })).status).toBe(400);
      expect((await transition(deps, { action: "approve", status: "done" })).status).toBe(400);
      expect((await transition(deps, { action: "approve" }, UNKNOWN)).status).toBe(404);
    });
  });
});

describe("journal d'activité", () => {
  it("liste les entrées, la plus récente d'abord, avec un curseur", async () => {
    const { deps } = setup();
    const officeId = await createOffice(deps);
    await createAgent(deps, officeId);
    await createAgent(deps, officeId);
    const first = await json(await handlers.listActivity(call("/api/activity?limit=2"), deps));
    expect(first.entries.map((e: { kind: string }) => e.kind)).toEqual([
      "agent.hired",
      "agent.hired",
    ]);
    expect(first.nextCursor).toBe(first.entries[1].id);
    const second = await json(
      await handlers.listActivity(call(`/api/activity?limit=2&before=${first.nextCursor}`), deps),
    );
    expect(second.entries.map((e: { kind: string }) => e.kind)).toEqual(["office.opened"]);
    expect(second.nextCursor).toBeNull();
  });

  it("filtre par bureau et applique une limite par défaut", async () => {
    const { deps } = setup();
    const officeId = await createOffice(deps);
    await createOffice(deps, { ...officeBody, name: "Autre" });
    const filtered = await json(
      await handlers.listActivity(call(`/api/activity?officeId=${officeId}`), deps),
    );
    expect(filtered.entries).toHaveLength(1);
    expect(filtered.entries[0]).toMatchObject({ kind: "office.opened", officeId, at: 1_000 });
  });

  it("refuse une limite hors bornes (422), un filtre mal formé (400)", async () => {
    const { deps } = setup();
    for (const limit of ["0", "101"]) {
      const response = await handlers.listActivity(call(`/api/activity?limit=${limit}`), deps);
      expect(response.status).toBe(422);
      expect((await json(response)).error.field).toBe("limit");
    }
    for (const query of ["?limit=abc", "?limit=1.5", "?officeId=x", "?before=x", "?extra=1"]) {
      expect((await handlers.listActivity(call(`/api/activity${query}`), deps)).status).toBe(400);
    }
  });
});

describe("catalogue personnel (#13)", () => {
  const profileBody = {
    name: "Léa",
    jobTitle: "Relectrice de textes",
    instructions: "Tu relis les textes.",
    capabilities: ["read"],
    model: "sonnet",
    color: "#3b82f6",
  };

  it("crée un profil (201) puis le liste après le catalogue intégré", async () => {
    const { deps } = setup();
    const created = await handlers.createCustomProfile(
      call("/api/catalogue", { method: "POST", body: profileBody }),
      deps,
    );
    expect(created.status).toBe(201);
    const listed = await json(await handlers.listCatalogue(call("/api/catalogue"), deps));
    expect(listed.profiles.at(-1)).toMatchObject({
      createdByUser: true,
      draft: { name: "Léa", systemPrompt: "Tu relis les textes.", toolApproval: "auto_read_only" },
    });
  });

  it("expose les capacités du profil et ses outils à demander, plus d'outils « prévus » (#69)", async () => {
    const { deps } = setup();
    await handlers.createCustomProfile(
      call("/api/catalogue", {
        method: "POST",
        body: { ...profileBody, capabilities: ["read", "commands"] },
      }),
      deps,
    );
    const listed = await json(await handlers.listCatalogue(call("/api/catalogue"), deps));
    const profile = listed.profiles.at(-1);
    expect(profile.capabilities).toEqual(["read", "commands"]);
    expect(profile.draft.requestableTools).toEqual([...CAPABILITY_TOOLS.commands]);
    expect(profile).not.toHaveProperty("expectedApprovalTools");
    const reviewer = listed.profiles.find((p: { id: string }) => p.id === "reviewer");
    expect(reviewer.capabilities).toEqual(["read", "commands"]);
  });

  it("refuse une règle métier en 422 avec le champ", async () => {
    const { deps } = setup();
    const response = await handlers.createCustomProfile(
      call("/api/catalogue", { method: "POST", body: { ...profileBody, capabilities: [] } }),
      deps,
    );
    expect(response.status).toBe(422);
    expect((await json(response)).error.field).toBe("capabilities");
  });

  it("refuse une clé inconnue en 400", async () => {
    const { deps } = setup();
    const response = await handlers.createCustomProfile(
      call("/api/catalogue", { method: "POST", body: { ...profileBody, allowedTools: ["Bash"] } }),
      deps,
    );
    expect(response.status).toBe(400);
  });
});

describe("bureau et agent du CEO (#87)", () => {
  const ceoSetup = async () => {
    const context = setup();
    const ceo = await context.world.seedCeo();
    return { ...context, ceoOfficeId: ceo.office.id, ceoId: ceo.agent.id };
  };
  const patch = (path: string, body: object) => call(path, { method: "PATCH", body });

  it("expose le type kind dans les bureaux et les agents", async () => {
    const { deps, ceoOfficeId } = await ceoSetup();
    const officeId = await createOffice(deps);
    const offices = (await json(await handlers.listOffices(call("/api/offices"), deps))).offices;
    expect(offices.map((o: { kind: string }) => o.kind).sort()).toEqual(["ceo", "standard"]);
    expect(offices.find((o: { id: string }) => o.id === ceoOfficeId)).toMatchObject({
      kind: "ceo",
      workingDirectory: "",
    });
    await createAgent(deps, officeId);
    const agents = (await json(await handlers.listAgents(call("/api/agents"), deps))).agents;
    expect(agents.map((a: { kind: string }) => a.kind).sort()).toEqual(["ceo", "hired"]);
  });

  it.each([{ name: "Autre" }, { ambiance: "gaming" }, { seats: 4 }])(
    "refuse en 409 de modifier le bureau du CEO : %o",
    async (body) => {
      const { deps, ceoOfficeId } = await ceoSetup();
      const response = await handlers.updateOffice(
        patch(`/api/offices/${ceoOfficeId}`, body),
        deps,
        { officeId: ceoOfficeId },
      );
      expect(response.status).toBe(409);
      const { error } = await json(response);
      expect(error).toMatchObject({ code: "ceo_office_locked" });
      expect(error.message).toMatch(/CEO/);
    },
  );

  it("refuse en 409 de supprimer le bureau du CEO", async () => {
    const { deps, ceoOfficeId } = await ceoSetup();
    const response = await handlers.deleteOffice(
      call(`/api/offices/${ceoOfficeId}`, { method: "DELETE" }),
      deps,
      { officeId: ceoOfficeId },
    );
    expect(response.status).toBe(409);
    expect((await json(response)).error.code).toBe("ceo_office_locked");
  });

  it("refuse en 409 d'embaucher dans le bureau du CEO, ou d'y envoyer un agent", async () => {
    const { deps, ceoOfficeId } = await ceoSetup();
    const hire = await handlers.createAgent(
      call("/api/agents", { method: "POST", body: { ...agentBody, officeId: ceoOfficeId } }),
      deps,
    );
    expect(hire.status).toBe(409);
    expect((await json(hire)).error.code).toBe("ceo_office_no_hiring");

    const officeId = await createOffice(deps);
    const agentId = await createAgent(deps, officeId);
    const move = await handlers.updateAgent(
      patch(`/api/agents/${agentId}`, { officeId: ceoOfficeId }),
      deps,
      { agentId },
    );
    expect(move.status).toBe(409);
    expect((await json(move)).error.code).toBe("ceo_office_no_hiring");
  });

  it("refuse en 409 de modifier, déplacer ou renvoyer le CEO", async () => {
    const { deps, ceoId } = await ceoSetup();
    const officeId = await createOffice(deps);
    for (const body of [{ name: "Autre" }, { officeId }, { officeId: null }]) {
      const response = await handlers.updateAgent(patch(`/api/agents/${ceoId}`, body), deps, {
        agentId: ceoId,
      });
      expect(response.status).toBe(409);
      const { error } = await json(response);
      expect(error.code).toBe("ceo_locked");
      expect(error.message).toMatch(/CEO/);
    }
    const dismissed = await handlers.deleteAgent(
      call(`/api/agents/${ceoId}`, { method: "DELETE" }),
      deps,
      { agentId: ceoId },
    );
    expect(dismissed.status).toBe(409);
    expect((await json(dismissed)).error.code).toBe("ceo_locked");
  });

  it("accepte une tâche attribuée au CEO, qui reste en attente : la répartition ne la réserve pas", async () => {
    const { deps, uow, ceoOfficeId, ceoId } = await ceoSetup();
    const created = await handlers.createTask(
      call("/api/tasks", {
        method: "POST",
        body: { officeId: ceoOfficeId, agentId: ceoId, title: "À répartir", description: "" },
      }),
      deps,
    );
    expect(created.status).toBe(201);
    expect((await json(created)).task).toMatchObject({
      status: "todo",
      agentId: ceoId,
      officeId: ceoOfficeId,
    });
    const dispatched = await handlers.dispatchTasks(
      call("/api/tasks/dispatch", { method: "POST", body: { capacity: 4 } }),
      deps,
    );
    expect((await json(dispatched)).assignments).toEqual([]);
    expect(uow.snapshot().tasks[0]).toMatchObject({ status: "todo", attempt: null });
  });
});
