import { describe, expect, it } from "vitest";
import { taskFixture } from "../../../testing/organisation-fixtures";
import { toTaskView } from "../../../testing/to-task-view";
import { HttpOrganisationApi, toTask, type FetchLike } from "./http-organisation-api";

const officeDto = {
  id: "11111111-1111-4111-8111-111111111111",
  kind: "standard",
  name: "Studio",
  workingDirectory: "apps/web",
  seats: 4,
  slot: { x: 1, y: -2 },
  ambiance: "garden",
  toolAccess: { mode: "explicit", toolIds: ["docs"] },
  createdAt: 10,
  updatedAt: 20,
  extra: "ignoré",
};
const agentDto = {
  id: "22222222-2222-4222-8222-222222222222",
  kind: "hired",
  profileId: null,
  name: "Ada",
  role: "Développeuse",
  systemPrompt: "Tu es Ada.",
  allowedTools: ["Read"],
  toolApproval: "auto_read_only",
  model: "",
  officeId: officeDto.id,
  appearance: { color: "#aabbcc" },
  toolAccess: { mode: "inherit" },
  createdAt: 1,
  updatedAt: 2,
};

interface Call {
  url: string;
  init: RequestInit;
}

/** Faux `fetch` : enregistre les appels et répond avec ce qu'on lui donne. */
function fakeFetch(respond: () => Response | Promise<Response>) {
  const calls: Call[] = [];
  const fetchFn: FetchLike = async (url, init) => {
    calls.push({ url, init: init ?? {} });
    return respond();
  };
  return { fetchFn, calls };
}

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

const unavailable = { ok: false, error: { kind: "unavailable" } };

describe("HttpOrganisationApi — lectures", () => {
  it("lit les bureaux sans cache et les traduit en entités du domaine", async () => {
    const { fetchFn, calls } = fakeFetch(() => json(200, { offices: [officeDto] }));
    const result = await new HttpOrganisationApi(fetchFn).listOffices();
    expect(calls[0]?.url).toBe("/api/offices");
    expect(calls[0]?.init.method ?? "GET").toBe("GET");
    expect(calls[0]?.init.cache).toBe("no-store");
    expect(result).toEqual({
      ok: true,
      value: [
        {
          id: officeDto.id,
          kind: "standard",
          name: "Studio",
          workingDirectory: "apps/web",
          seats: 4,
          slot: { x: 1, y: -2 },
          ambiance: "garden",
          toolAccess: { mode: "explicit", toolIds: ["docs"] },
          guidelines: [],
          createdAt: 10,
          updatedAt: 20,
        },
      ],
    });
  });

  describe("accès aux outils d'un bureau et d'un agent (#116)", () => {
    const reads = async (dto: object, kind: "office" | "agent") => {
      const { fetchFn } = fakeFetch(() =>
        json(200, kind === "office" ? { offices: [dto] } : { agents: [dto] }),
      );
      const api = new HttpOrganisationApi(fetchFn);
      return kind === "office" ? api.listOffices() : api.listAgents();
    };

    it.each(["office", "agent"] as const)(
      "%s : un accès absent (serveur plus ancien) vaut inherit",
      async (kind) => {
        const base = kind === "office" ? officeDto : agentDto;
        const { toolAccess: _omitted, ...without } = base;
        void _omitted;
        const result = await reads(without, kind);
        expect(result.ok && result.value[0]?.toolAccess).toEqual({ mode: "inherit" });
      },
    );

    it.each(["office", "agent"] as const)("%s : lit un accès explicite, en copie", async (kind) => {
      const access = { mode: "explicit", toolIds: ["a", "b"] };
      const base = kind === "office" ? officeDto : agentDto;
      const result = await reads({ ...base, toolAccess: access }, kind);
      expect(result.ok && result.value[0]?.toolAccess).toEqual(access);
    });

    it.each([
      ["mode inconnu", { mode: "all" }],
      ["explicit sans liste", { mode: "explicit" }],
      ["liste non textuelle", { mode: "explicit", toolIds: [1] }],
      ["inherit avec liste", { mode: "inherit", toolIds: [] }],
      ["non objet", "inherit"],
    ])("est « indisponible » si l'accès est mal formé : %s", async (_label, toolAccess) => {
      expect(await reads({ ...officeDto, toolAccess }, "office")).toEqual(unavailable);
      expect(await reads({ ...agentDto, toolAccess }, "agent")).toEqual(unavailable);
    });
  });

  it("lit les agents (officeId nul permis)", async () => {
    const { fetchFn, calls } = fakeFetch(() =>
      json(200, { agents: [agentDto, { ...agentDto, id: "autre", officeId: null }] }),
    );
    const result = await new HttpOrganisationApi(fetchFn).listAgents();
    expect(calls[0]?.url).toBe("/api/agents");
    expect(result.ok && result.value.map((agent) => agent.officeId)).toEqual([officeDto.id, null]);
    expect(result.ok && result.value[0]).toEqual(agentDto);
  });

  it("préfixe l'URL de base fournie", async () => {
    const { fetchFn, calls } = fakeFetch(() => json(200, { offices: [] }));
    await new HttpOrganisationApi(fetchFn, "http://127.0.0.1:3000").listOffices();
    expect(calls[0]?.url).toBe("http://127.0.0.1:3000/api/offices");
  });

  it("est « indisponible » sur 503 (API désactivée)", async () => {
    const { fetchFn } = fakeFetch(() =>
      json(503, { error: { code: "api_disabled", message: "Désactivée." } }),
    );
    expect(await new HttpOrganisationApi(fetchFn).listOffices()).toEqual(unavailable);
  });

  it("est « indisponible » pour tout statut d'erreur d'une lecture (403, 500)", async () => {
    for (const status of [403, 500]) {
      const { fetchFn } = fakeFetch(() => json(status, { error: { code: "x", message: "m" } }));
      expect(await new HttpOrganisationApi(fetchFn).listAgents()).toEqual(unavailable);
    }
  });

  it("est « indisponible » quand le réseau échoue", async () => {
    const fetchFn: FetchLike = async () => {
      throw new TypeError("Failed to fetch");
    };
    expect(await new HttpOrganisationApi(fetchFn).listOffices()).toEqual(unavailable);
  });

  it("est « indisponible » sur un JSON invalide", async () => {
    const { fetchFn } = fakeFetch(() => new Response("<html>", { status: 200 }));
    expect(await new HttpOrganisationApi(fetchFn).listOffices()).toEqual(unavailable);
  });

  it("est « indisponible » sur une réponse de mauvaise forme", async () => {
    const bad = [
      { offices: "non" },
      { offices: [{ ...officeDto, seats: "4" }] },
      { offices: [{ ...officeDto, seats: 4.5 }] },
      { offices: [officeDto, { ...officeDto, name: "Autre" }] },
      { offices: [{ ...officeDto, name: undefined }] },
      { offices: [{ ...officeDto, slot: undefined }] },
      { offices: [{ ...officeDto, slot: { x: 1.5, y: 0 } }] },
      { offices: [{ ...officeDto, slot: { x: 99, y: 0 } }] },
      { offices: [{ ...officeDto, slot: { x: "1", y: 0 } }] },
      { offices: [{ ...officeDto, ambiance: "marbre" }] },
      { offices: [{ ...officeDto, ambiance: undefined }] },
      { offices: [{ ...officeDto, kind: "chef" }] },
      { offices: [{ ...officeDto, kind: undefined }] },
      { offices: [officeDto, { ...officeDto, id: "autre-id" }] },
      {
        offices: [
          { ...officeDto, id: "id-a" },
          { ...officeDto, id: "id-b" },
        ],
      },
      { offices: [null] },
      null,
    ];
    for (const body of bad) {
      const { fetchFn } = fakeFetch(() => json(200, body));
      expect(await new HttpOrganisationApi(fetchFn).listOffices()).toEqual(unavailable);
    }
    const badAgents = [
      { agents: [{ ...agentDto, toolApproval: "tout" }] },
      { agents: [{ ...agentDto, allowedTools: [1] }] },
      { agents: [{ ...agentDto, officeId: 3 }] },
      { agents: [{ ...agentDto, appearance: null }] },
      { agents: [{ ...agentDto, appearance: { color: "rouge" } }] },
      { agents: [{ ...agentDto, appearance: { color: "#abc" } }] },
      { agents: [agentDto, { ...agentDto, name: "Doublon" }] },
      { agents: [{ ...agentDto, createdAt: "1" }] },
    ];
    for (const body of badAgents) {
      const { fetchFn } = fakeFetch(() => json(200, body));
      expect(await new HttpOrganisationApi(fetchFn).listAgents()).toEqual(unavailable);
    }
  });
});

describe("HttpOrganisationApi — emplacements libres", () => {
  it("lit GET /api/offices/free-slots sans cache", async () => {
    const { fetchFn, calls } = fakeFetch(() =>
      json(200, {
        slots: [
          { x: 0, y: -1 },
          { x: 1, y: 0 },
        ],
      }),
    );
    const result = await new HttpOrganisationApi(fetchFn).listFreeSlots();
    expect(calls[0]?.url).toBe("/api/offices/free-slots");
    expect(calls[0]?.init.cache).toBe("no-store");
    expect(result).toEqual({
      ok: true,
      value: [
        { x: 0, y: -1 },
        { x: 1, y: 0 },
      ],
    });
  });

  it("est « indisponible » sur une réponse de mauvaise forme ou une erreur", async () => {
    for (const body of [
      { slots: "non" },
      { slots: [{ x: 1 }] },
      { slots: [{ x: 99, y: 0 }] },
      { slots: [] },
      {
        slots: [
          { x: 1, y: 0 },
          { x: 1, y: 0 },
        ],
      },
      null,
    ]) {
      const { fetchFn } = fakeFetch(() => json(200, body));
      expect(await new HttpOrganisationApi(fetchFn).listFreeSlots()).toEqual(unavailable);
    }
    const { fetchFn } = fakeFetch(() => json(503, {}));
    expect(await new HttpOrganisationApi(fetchFn).listFreeSlots()).toEqual(unavailable);
  });
});

describe("HttpOrganisationApi — création d'un bureau", () => {
  const draft = { name: "Studio", workingDirectory: "apps/web", seats: 4 };

  it("envoie le brouillon en JSON et renvoie le bureau créé", async () => {
    const { fetchFn, calls } = fakeFetch(() => json(201, { office: officeDto }));
    const result = await new HttpOrganisationApi(fetchFn).createOffice(draft);
    expect(calls[0]?.url).toBe("/api/offices");
    expect(calls[0]?.init.method).toBe("POST");
    expect(new Headers(calls[0]?.init.headers).get("content-type")).toBe("application/json");
    expect(JSON.parse(String(calls[0]?.init.body))).toEqual(draft);
    expect(result.ok && result.value).toMatchObject({ id: officeDto.id, name: "Studio" });
  });

  it("envoie l'emplacement et l'ambiance demandés", async () => {
    const { fetchFn, calls } = fakeFetch(() => json(201, { office: officeDto }));
    const withPlacement = { ...draft, slot: { x: 1, y: -2 }, ambiance: "garden" };
    await new HttpOrganisationApi(fetchFn).createOffice(withPlacement);
    expect(JSON.parse(String(calls[0]?.init.body))).toEqual(withPlacement);
  });

  it("renvoie le refus slot_taken / slot_not_adjacent avec le message de l'API", async () => {
    for (const [status, code] of [
      [409, "slot_taken"],
      [422, "slot_not_adjacent"],
    ] as const) {
      const { fetchFn } = fakeFetch(() =>
        json(status, { error: { code, message: "Emplacement refusé." } }),
      );
      expect(await new HttpOrganisationApi(fetchFn).createOffice(draft)).toEqual({
        ok: false,
        error: { kind: "rejected", code, message: "Emplacement refusé." },
      });
    }
  });

  it("renvoie l'erreur de validation de l'API, message et champ compris", async () => {
    const { fetchFn } = fakeFetch(() =>
      json(422, { error: { code: "invalid", message: "Nom invalide.", field: "name" } }),
    );
    expect(await new HttpOrganisationApi(fetchFn).createOffice(draft)).toEqual({
      ok: false,
      error: { kind: "rejected", code: "invalid", message: "Nom invalide.", field: "name" },
    });
  });

  it("renvoie une erreur sans champ telle quelle", async () => {
    const { fetchFn } = fakeFetch(() =>
      json(409, { error: { code: "office_full", message: "Bureau plein." } }),
    );
    expect(await new HttpOrganisationApi(fetchFn).createOffice(draft)).toEqual({
      ok: false,
      error: { kind: "rejected", code: "office_full", message: "Bureau plein." },
    });
  });

  it("est « indisponible » sur 503, erreur réseau ou erreur serveur sans corps lisible", async () => {
    const cases: Array<() => Response> = [
      () => json(503, { error: { code: "api_disabled", message: "Désactivée." } }),
      () => new Response("boom", { status: 500 }),
    ];
    for (const respond of cases) {
      const { fetchFn } = fakeFetch(respond);
      expect(await new HttpOrganisationApi(fetchFn).createOffice(draft)).toEqual(unavailable);
    }
    const failing: FetchLike = async () => {
      throw new TypeError("Failed to fetch");
    };
    expect(await new HttpOrganisationApi(failing).createOffice(draft)).toEqual(unavailable);
  });

  it("donne un message générique à un refus 4xx sans corps lisible", async () => {
    const { fetchFn } = fakeFetch(() => new Response("nope", { status: 400 }));
    const result = await new HttpOrganisationApi(fetchFn).createOffice(draft);
    expect(result.ok).toBe(false);
    if (result.ok || result.error.kind !== "rejected") throw new Error("rejected attendu");
    expect(result.error.message).toMatch(/refus|inattendue/i);
  });

  it("est « indisponible » si le succès n'a pas la forme attendue", async () => {
    const { fetchFn } = fakeFetch(() => json(201, { office: { id: 1 } }));
    expect(await new HttpOrganisationApi(fetchFn).createOffice(draft)).toEqual(unavailable);
  });

  it("est « indisponible » (pas « refusé ») quand le délai est dépassé : le bureau a pu être créé", async () => {
    const timeout: FetchLike = async () => {
      throw new DOMException("The operation timed out.", "TimeoutError");
    };
    expect(await new HttpOrganisationApi(timeout).createOffice(draft)).toEqual(unavailable);
  });
});

describe("HttpOrganisationApi — modification d'un bureau (#44)", () => {
  it("envoie un PATCH JSON sur le bureau et renvoie le bureau modifié", async () => {
    const { fetchFn, calls } = fakeFetch(() => json(200, { office: officeDto }));
    const result = await new HttpOrganisationApi(fetchFn).updateOffice(officeDto.id, {
      name: "Studio",
      ambiance: "garden",
    });
    expect(calls[0]?.url).toBe(`/api/offices/${officeDto.id}`);
    expect(calls[0]?.init.method).toBe("PATCH");
    expect(calls[0]?.init.cache).toBe("no-store");
    expect(new Headers(calls[0]?.init.headers).get("content-type")).toBe("application/json");
    expect(JSON.parse(String(calls[0]?.init.body))).toEqual({ name: "Studio", ambiance: "garden" });
    expect(result.ok && result.value).toMatchObject({ id: officeDto.id, ambiance: "garden" });
  });

  it("encode l'identifiant dans l'URL", async () => {
    const { fetchFn, calls } = fakeFetch(() => json(200, { office: officeDto }));
    await new HttpOrganisationApi(fetchFn).updateOffice("a/b", { name: "X" });
    expect(calls[0]?.url).toBe("/api/offices/a%2Fb");
  });

  it("renvoie le refus de l'API avec son code et son message", async () => {
    const { fetchFn } = fakeFetch(() =>
      json(404, { error: { code: "not_found", message: "Bureau introuvable." } }),
    );
    expect(await new HttpOrganisationApi(fetchFn).updateOffice("x", { name: "X" })).toEqual({
      ok: false,
      error: { kind: "rejected", code: "not_found", message: "Bureau introuvable." },
    });
  });

  it("session expirée (401) : refus `unauthenticated`, que l'UI traduit en retour à la connexion", async () => {
    const { fetchFn } = fakeFetch(() =>
      json(401, { error: { code: "unauthenticated", message: "Authentification requise." } }),
    );
    expect(await new HttpOrganisationApi(fetchFn).updateOffice("x", { name: "X" })).toEqual({
      ok: false,
      error: { kind: "rejected", code: "unauthenticated", message: "Authentification requise." },
    });
  });

  it("est « indisponible » sur erreur serveur, réseau ou réponse de mauvaise forme", async () => {
    const cases: Array<() => Response> = [
      () => json(500, {}),
      () => json(200, { office: { ...officeDto, ambiance: "marbre" } }),
      () => json(200, {}),
    ];
    for (const respond of cases) {
      const { fetchFn } = fakeFetch(respond);
      expect(await new HttpOrganisationApi(fetchFn).updateOffice("x", { name: "X" })).toEqual(
        unavailable,
      );
    }
    const failing: FetchLike = async () => {
      throw new TypeError("réseau");
    };
    expect(await new HttpOrganisationApi(failing).updateOffice("x", { name: "X" })).toEqual(
      unavailable,
    );
  });
});

describe("HttpOrganisationApi — fermeture d'un bureau (#44)", () => {
  it("envoie un DELETE et accepte la réponse 204 sans corps", async () => {
    const { fetchFn, calls } = fakeFetch(() => new Response(null, { status: 204 }));
    const result = await new HttpOrganisationApi(fetchFn).closeOffice(officeDto.id);
    expect(calls[0]?.url).toBe(`/api/offices/${officeDto.id}`);
    expect(calls[0]?.init.method).toBe("DELETE");
    expect(calls[0]?.init.cache).toBe("no-store");
    expect(result).toEqual({ ok: true, value: undefined });
  });

  it("renvoie le refus bureau non vide avec le message de l'API", async () => {
    const { fetchFn } = fakeFetch(() =>
      json(409, { error: { code: "office_not_empty", message: "Le bureau a encore des agents." } }),
    );
    expect(await new HttpOrganisationApi(fetchFn).closeOffice("x")).toEqual({
      ok: false,
      error: {
        kind: "rejected",
        code: "office_not_empty",
        message: "Le bureau a encore des agents.",
      },
    });
  });

  it("est « indisponible » sur 503, erreur serveur ou réseau", async () => {
    for (const status of [500, 503]) {
      const { fetchFn } = fakeFetch(() => json(status, {}));
      expect(await new HttpOrganisationApi(fetchFn).closeOffice("x")).toEqual(unavailable);
    }
    const failing: FetchLike = async () => {
      throw new TypeError("réseau");
    };
    expect(await new HttpOrganisationApi(failing).closeOffice("x")).toEqual(unavailable);
  });
});

describe("HttpOrganisationApi — recrutement", () => {
  const request = {
    profileId: "frontend-developer",
    model: "",
    officeId: officeDto.id,
  };

  it("envoie la demande en JSON (POST /api/agents) et renvoie l'agent recruté", async () => {
    const { fetchFn, calls } = fakeFetch(() => json(201, { agent: agentDto }));
    const result = await new HttpOrganisationApi(fetchFn).hireAgent(request);
    expect(calls[0]?.url).toBe("/api/agents");
    expect(calls[0]?.init.method).toBe("POST");
    expect(new Headers(calls[0]?.init.headers).get("content-type")).toBe("application/json");
    expect(JSON.parse(String(calls[0]?.init.body))).toEqual(request);
    expect(result).toEqual({ ok: true, value: agentDto });
  });

  it("lit le profil d'origine de l'agent (#299) ; absent : aucun profil, de mauvaise forme : indisponible", async () => {
    const withProfile = fakeFetch(() =>
      json(201, { agent: { ...agentDto, profileId: "reviewer" } }),
    );
    expect(await new HttpOrganisationApi(withProfile.fetchFn).hireAgent(request)).toEqual({
      ok: true,
      value: { ...agentDto, profileId: "reviewer" },
    });
    const { profileId: _omitted, ...legacy } = agentDto;
    void _omitted;
    const absent = fakeFetch(() => json(201, { agent: legacy }));
    expect(await new HttpOrganisationApi(absent.fetchFn).hireAgent(request)).toEqual({
      ok: true,
      value: agentDto,
    });
    const broken = fakeFetch(() => json(201, { agent: { ...agentDto, profileId: 3 } }));
    expect(await new HttpOrganisationApi(broken.fetchFn).hireAgent(request)).toEqual(unavailable);
  });

  it("renvoie le refus 4xx de l'API : message, champ et code (dont office_full)", async () => {
    const full = fakeFetch(() =>
      json(409, { error: { code: "office_full", message: "Le bureau n'a plus de place libre." } }),
    );
    expect(await new HttpOrganisationApi(full.fetchFn).hireAgent(request)).toEqual({
      ok: false,
      error: {
        kind: "rejected",
        code: "office_full",
        message: "Le bureau n'a plus de place libre.",
      },
    });
    const invalid = fakeFetch(() =>
      json(422, { error: { code: "invalid", message: "Nom invalide.", field: "name" } }),
    );
    expect(await new HttpOrganisationApi(invalid.fetchFn).hireAgent(request)).toEqual({
      ok: false,
      error: { kind: "rejected", code: "invalid", message: "Nom invalide.", field: "name" },
    });
  });

  it("donne un message générique à un refus 4xx illisible", async () => {
    const { fetchFn } = fakeFetch(() => new Response("nope", { status: 400 }));
    const result = await new HttpOrganisationApi(fetchFn).hireAgent(request);
    expect(result).toMatchObject({ ok: false, error: { kind: "rejected" } });
  });

  it("est « indisponible » sur 503, 5xx, réseau, délai ou réponse de mauvaise forme", async () => {
    const cases: Array<() => Response> = [
      () => json(503, { error: { code: "api_disabled", message: "Désactivée." } }),
      () => new Response("boom", { status: 500 }),
      () => json(201, { agent: { ...agentDto, appearance: { color: "rouge" } } }),
      () => json(201, { agent: null }),
      () => json(201, {}),
    ];
    for (const respond of cases) {
      const { fetchFn } = fakeFetch(respond);
      expect(await new HttpOrganisationApi(fetchFn).hireAgent(request)).toEqual(unavailable);
    }
    const failing: FetchLike = async () => {
      throw new DOMException("timeout", "TimeoutError");
    };
    expect(await new HttpOrganisationApi(failing).hireAgent(request)).toEqual(unavailable);
  });
});

describe("HttpOrganisationApi — modifier, déplacer et renvoyer un agent (#52)", () => {
  it("envoie en un seul PATCH la configuration et le bureau cible, et renvoie l'agent", async () => {
    const { fetchFn, calls } = fakeFetch(() =>
      json(200, { agent: { ...agentDto, name: "Rose", officeId: officeDto.id } }),
    );
    const result = await new HttpOrganisationApi(fetchFn).reviseAgent(agentDto.id, {
      changes: { name: "Rose", toolApproval: "ask_always", appearance: { color: "#3b82f6" } },
      officeId: officeDto.id,
    });
    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe(`/api/agents/${agentDto.id}`);
    expect(calls[0]?.init.method).toBe("PATCH");
    expect(calls[0]?.init.cache).toBe("no-store");
    expect(new Headers(calls[0]?.init.headers).get("content-type")).toBe("application/json");
    expect(JSON.parse(String(calls[0]?.init.body))).toEqual({
      name: "Rose",
      toolApproval: "ask_always",
      appearance: { color: "#3b82f6" },
      officeId: officeDto.id,
    });
    expect(result.ok && result.value).toMatchObject({ id: agentDto.id, name: "Rose" });
  });

  it("n'envoie pas de bureau quand l'agent ne bouge pas, ni de champ vide", async () => {
    const { fetchFn, calls } = fakeFetch(() => json(200, { agent: agentDto }));
    await new HttpOrganisationApi(fetchFn).reviseAgent("a/b", { changes: { role: "Cheffe" } });
    expect(calls[0]?.url).toBe("/api/agents/a%2Fb");
    expect(JSON.parse(String(calls[0]?.init.body))).toEqual({ role: "Cheffe" });
  });

  it("renvoie le refus de l'API (agent occupé, bureau plein, introuvable) avec code et message", async () => {
    const { fetchFn } = fakeFetch(() =>
      json(409, { error: { code: "agent_has_open_tasks", message: "L'agent a des tâches." } }),
    );
    expect(
      await new HttpOrganisationApi(fetchFn).reviseAgent("x", { changes: {}, officeId: "o" }),
    ).toEqual({
      ok: false,
      error: { kind: "rejected", code: "agent_has_open_tasks", message: "L'agent a des tâches." },
    });
  });

  it("est « indisponible » sur 5xx, réseau ou réponse de mauvaise forme", async () => {
    const cases: Array<() => Response> = [
      () => json(500, {}),
      () => json(503, {}),
      () => json(200, {}),
      () => json(200, { agent: { ...agentDto, appearance: { color: "bleu" } } }),
    ];
    for (const respond of cases) {
      const { fetchFn } = fakeFetch(respond);
      expect(
        await new HttpOrganisationApi(fetchFn).reviseAgent("x", { changes: { name: "X" } }),
      ).toEqual(unavailable);
    }
    const failing: FetchLike = async () => {
      throw new TypeError("réseau");
    };
    expect(
      await new HttpOrganisationApi(failing).reviseAgent("x", { changes: { name: "X" } }),
    ).toEqual(unavailable);
  });

  it("renvoie un agent : DELETE, réponse 204 sans corps", async () => {
    const { fetchFn, calls } = fakeFetch(() => new Response(null, { status: 204 }));
    const result = await new HttpOrganisationApi(fetchFn).dismissAgent(agentDto.id);
    expect(calls[0]?.url).toBe(`/api/agents/${agentDto.id}`);
    expect(calls[0]?.init.method).toBe("DELETE");
    expect(calls[0]?.init.cache).toBe("no-store");
    expect(result).toEqual({ ok: true, value: undefined });
  });

  it("renvoi refusé (tâche en cours) : code et message de l'API ; indisponible sur 5xx ou réseau", async () => {
    const { fetchFn } = fakeFetch(() =>
      json(409, { error: { code: "agent_has_open_tasks", message: "L'agent a des tâches." } }),
    );
    expect(await new HttpOrganisationApi(fetchFn).dismissAgent("x")).toEqual({
      ok: false,
      error: { kind: "rejected", code: "agent_has_open_tasks", message: "L'agent a des tâches." },
    });
    const server = fakeFetch(() => json(500, {}));
    expect(await new HttpOrganisationApi(server.fetchFn).dismissAgent("x")).toEqual(unavailable);
    const failing: FetchLike = async () => {
      throw new TypeError("réseau");
    };
    expect(await new HttpOrganisationApi(failing).dismissAgent("x")).toEqual(unavailable);
  });
});

const ATTEMPT = "33333333-3333-4333-8333-333333333333";
const TASK = "44444444-4444-4444-8444-444444444444";
const assignmentDto = {
  taskId: TASK,
  attemptId: ATTEMPT,
  agent: {
    id: agentDto.id,
    name: "Ada",
    systemPrompt: "Tu es Ada.",
    allowedTools: ["Read"],
    toolApproval: "auto_read_only",
    model: "",
  },
  workingDirectory: "apps/web",
  prompt: "Écrire",
  tools: [],
};
const usage = {
  inputTokens: 1,
  outputTokens: 2,
  cacheReadInputTokens: 3,
  cacheCreationInputTokens: 4,
  costUsd: 0.5,
  durationMs: 6,
  numTurns: 7,
};

const bodyOf = (call: Call | undefined): unknown => JSON.parse(String(call?.init.body));

describe("HttpOrganisationApi — relais des événements du cycle de vie (#56)", () => {
  const ref = { taskId: TASK, agentId: agentDto.id, attemptId: ATTEMPT };

  it.each([
    ["started", { type: "started", ...ref } as const, { type: "task.started", ...ref }],
    [
      "completed (resultTruncated devient truncated)",
      { type: "completed", ...ref, result: "ok", resultTruncated: true, usage } as const,
      { type: "task.completed", ...ref, result: "ok", truncated: true, usage },
    ],
    [
      "completed avec verdict (transmis tel quel)",
      {
        type: "completed",
        ...ref,
        result: "ok",
        resultTruncated: false,
        usage,
        verdict: { outcome: "ko", comment: "À corriger.", missing: false },
      } as const,
      {
        type: "task.completed",
        ...ref,
        result: "ok",
        truncated: false,
        usage,
        verdict: { outcome: "ko", comment: "À corriger.", missing: false },
      },
    ],
    [
      "failed avec consommation",
      { type: "failed", ...ref, reason: "max_turns", message: "m", usage } as const,
      { type: "task.failed", ...ref, reason: "max_turns", message: "m", usage },
    ],
    [
      "failed sans consommation (usage omis)",
      { type: "failed", ...ref, reason: "interrupted", message: "m", usage: null } as const,
      { type: "task.failed", ...ref, reason: "interrupted", message: "m" },
    ],
    [
      "rejected",
      { type: "rejected", ...ref, reason: "agent_busy", message: "m" } as const,
      { type: "task.rejected", ...ref, reason: "agent_busy", message: "m" },
    ],
  ])("envoie %s à POST /api/bridge-events au format du protocole", async (_label, event, wire) => {
    const { fetchFn, calls } = fakeFetch(() => json(200, { outcome: "applied" }));
    const result = await new HttpOrganisationApi(fetchFn).relayLifecycleEvent(event);
    expect(calls[0]?.url).toBe("/api/bridge-events");
    expect(calls[0]?.init.method).toBe("POST");
    expect(bodyOf(calls[0])).toEqual(wire);
    expect(result).toEqual({ ok: true, value: { outcome: "applied" } });
  });

  it("relaie les livrables d'une fin de tâche (métadonnées seulement) et leur indicateur de troncature", async () => {
    const deliverables = [{ path: "docs/plan.md", title: "Plan", bytes: 12, origin: "created" }];
    const { fetchFn, calls } = fakeFetch(() => json(200, { outcome: "applied" }));
    await new HttpOrganisationApi(fetchFn).relayLifecycleEvent({
      type: "completed",
      ...ref,
      result: "ok",
      resultTruncated: false,
      usage: {
        inputTokens: 1,
        outputTokens: 1,
        cacheReadInputTokens: 0,
        cacheCreationInputTokens: 0,
        costUsd: 0,
        durationMs: 1,
        numTurns: 1,
      },
      deliverables,
    });
    expect(bodyOf(calls[0])).toMatchObject({ type: "task.completed", deliverables });
  });

  it("sans livrables, le corps n'en porte pas", async () => {
    const { fetchFn, calls } = fakeFetch(() => json(200, { outcome: "applied" }));
    await new HttpOrganisationApi(fetchFn).relayLifecycleEvent({
      type: "completed",
      ...ref,
      result: "ok",
      resultTruncated: false,
      usage: {
        inputTokens: 1,
        outputTokens: 1,
        cacheReadInputTokens: 0,
        cacheCreationInputTokens: 0,
        costUsd: 0,
        durationMs: 1,
        numTurns: 1,
      },
    });
    expect(bodyOf(calls[0])).not.toHaveProperty("deliverables");
  });

  it("renvoie l'issue « ignored »", async () => {
    const { fetchFn } = fakeFetch(() => json(200, { outcome: "ignored" }));
    expect(
      await new HttpOrganisationApi(fetchFn).relayLifecycleEvent({ type: "started", ...ref }),
    ).toEqual({ ok: true, value: { outcome: "ignored" } });
  });

  it("est « indisponible » sur réponse illisible, 5xx ou réseau ; un refus 4xx est rapporté", async () => {
    const event = { type: "started", ...ref } as const;
    const odd = fakeFetch(() => json(200, { outcome: "bizarre" }));
    expect(await new HttpOrganisationApi(odd.fetchFn).relayLifecycleEvent(event)).toEqual(
      unavailable,
    );
    const server = fakeFetch(() => json(500, {}));
    expect(await new HttpOrganisationApi(server.fetchFn).relayLifecycleEvent(event)).toEqual(
      unavailable,
    );
    const refused = fakeFetch(() =>
      json(404, { error: { code: "not_found", message: "Tâche introuvable." } }),
    );
    expect(await new HttpOrganisationApi(refused.fetchFn).relayLifecycleEvent(event)).toEqual({
      ok: false,
      error: { kind: "rejected", code: "not_found", message: "Tâche introuvable." },
    });
  });
});

describe("HttpOrganisationApi — réservation des tâches à répartir (#56)", () => {
  it("POST /api/tasks/dispatch { capacity } et traduit les affectations", async () => {
    const { fetchFn, calls } = fakeFetch(() => json(200, { assignments: [assignmentDto] }));
    const result = await new HttpOrganisationApi(fetchFn).claimTasks(3);
    expect(calls[0]?.url).toBe("/api/tasks/dispatch");
    expect(calls[0]?.init.method).toBe("POST");
    expect(bodyOf(calls[0])).toEqual({ capacity: 3 });
    expect(result).toEqual({ ok: true, value: [assignmentDto] });
  });

  it("joint les sessions vivantes, réduites à leur tâche et leur tentative (#468)", async () => {
    const { fetchFn, calls } = fakeFetch(() => json(200, { assignments: [] }));
    const session = { taskId: "t1", attemptId: "x1", agentId: "a1" };
    await new HttpOrganisationApi(fetchFn).claimTasks(3, [session]);
    expect(bodyOf(calls[0])).toEqual({ capacity: 3, alive: [{ taskId: "t1", attemptId: "x1" }] });
  });

  it("envoie une liste vide quand aucune session ne tourne (#468)", async () => {
    const { fetchFn, calls } = fakeFetch(() => json(200, { assignments: [] }));
    await new HttpOrganisationApi(fetchFn).claimTasks(3, []);
    expect(bodyOf(calls[0])).toEqual({ capacity: 3, alive: [] });
  });

  it("conserve la sorte d'étape d'une affectation", async () => {
    const { fetchFn } = fakeFetch(() =>
      json(200, { assignments: [{ ...assignmentDto, stepKind: "check" }] }),
    );
    const result = await new HttpOrganisationApi(fetchFn).claimTasks(1);
    expect(result).toEqual({ ok: true, value: [{ ...assignmentDto, stepKind: "check" }] });
  });

  it("une sorte d'étape inconnue rend la réponse suspecte (indisponible)", async () => {
    const { fetchFn } = fakeFetch(() =>
      json(200, { assignments: [{ ...assignmentDto, stepKind: "review" }] }),
    );
    expect(await new HttpOrganisationApi(fetchFn).claimTasks(1)).toEqual(unavailable);
  });

  describe("outils effectifs (#116)", () => {
    const docs = { id: "docs", kind: "plugin", name: "Documentation", path: "plugins/docs" };
    const claim = (tools: unknown) => {
      const { fetchFn } = fakeFetch(() =>
        json(200, { assignments: [{ ...assignmentDto, tools }] }),
      );
      return new HttpOrganisationApi(fetchFn).claimTasks(1);
    };

    it("conserve les outils de chaque type d'outil", async () => {
      const tools = [
        docs,
        { id: "p", kind: "plugin", name: "P", path: "plugins/p" },
        { id: "browser", kind: "browser", name: "Navigateur" },
      ];
      expect(await claim(tools)).toEqual({ ok: true, value: [{ ...assignmentDto, tools }] });
    });

    it("absents (serveur plus ancien) : liste vide", async () => {
      const { fetchFn } = fakeFetch(() =>
        json(200, { assignments: [{ ...assignmentDto, tools: undefined }] }),
      );
      expect(await new HttpOrganisationApi(fetchFn).claimTasks(1)).toEqual({
        ok: true,
        value: [assignmentDto],
      });
    });

    it("ne garde que les champs d'un outil : un champ en trop (secret) n'est jamais conservé", async () => {
      const result = await claim([{ ...docs, token: "ghp_x", headers: { A: "b" } }]);
      expect(result).toEqual({ ok: true, value: [{ ...assignmentDto, tools: [docs] }] });
      expect(JSON.stringify(result)).not.toContain("ghp_x");
    });

    it.each([
      ["non liste", "docs"],
      ["outil non objet", [3]],
      ["identifiant manquant", [{ ...docs, id: 1 }]],
      ["type inconnu", [{ ...docs, kind: "skill" }]],
      ["nom manquant", [{ ...docs, name: undefined }]],
      ["chemin non textuel", [{ ...docs, path: 4 }]],
    ])("est « indisponible » si les outils sont mal formés : %s", async (_label, tools) => {
      expect(await claim(tools)).toEqual(unavailable);
    });
  });

  describe("contexte d'organisation (#212)", () => {
    const organisation = {
      offices: [{ officeId: "o1", name: "Open Space" }],
      team: [{ agentId: "a1", name: "Ada", role: "Dev", officeId: "o1" }],
      sourceDepth: 0,
      remainingTaskCreations: 5,
    };
    const claim = (raw: unknown) =>
      new HttpOrganisationApi(
        fakeFetch(() => json(200, { assignments: [{ ...assignmentDto, organisation: raw }] }))
          .fetchFn,
      ).claimTasks(1);

    it("le conserve, sans champ en trop", async () => {
      const noisy = {
        ...organisation,
        extra: 1,
        team: [{ ...organisation.team[0], secret: "x" }],
      };
      expect(await claim(noisy)).toEqual({
        ok: true,
        value: [{ ...assignmentDto, organisation }],
      });
    });

    it("absent, l'affectation n'en porte pas", async () => {
      const { fetchFn } = fakeFetch(() => json(200, { assignments: [assignmentDto] }));
      const result = await new HttpOrganisationApi(fetchFn).claimTasks(1);
      expect(result.ok && result.value[0]).not.toHaveProperty("organisation");
    });

    describe("catalogue des workflows (#213)", () => {
      const workflows = {
        catalog: [
          {
            workflowId: "wf-1",
            name: "Rédiger puis relire",
            description: "",
            stepCount: 2,
            agentIds: ["a1"],
            needsRepair: false,
          },
        ],
        truncated: false,
        remainingWorkflowCreations: 2,
        remainingWorkflowStarts: 5,
      };

      it("le conserve, sans champ en trop", async () => {
        const noisy = {
          ...organisation,
          workflows: {
            ...workflows,
            extra: 1,
            catalog: [{ ...workflows.catalog[0], secret: "x" }],
          },
        };
        expect(await claim(noisy)).toEqual({
          ok: true,
          value: [{ ...assignmentDto, organisation: { ...organisation, workflows } }],
        });
      });

      it.each([
        ["non objet", 3],
        ["catalogue absent", { ...workflows, catalog: undefined }],
        ["workflow malformé", { ...workflows, catalog: [{ workflowId: "wf" }] }],
        [
          "agentIds non textuels",
          { ...workflows, catalog: [{ ...workflows.catalog[0], agentIds: [1] }] },
        ],
        [
          "needsRepair absent",
          { ...workflows, catalog: [{ ...workflows.catalog[0], needsRepair: 1 }] },
        ],
        ["troncature absente", { ...workflows, truncated: undefined }],
        ["budget d'un mauvais type", { ...workflows, remainingWorkflowStarts: "5" }],
      ])("est « indisponible » si le catalogue est mal formé : %s", async (_label, bad) => {
        expect(await claim({ ...organisation, workflows: bad })).toEqual(unavailable);
      });
    });

    it.each([
      ["non objet", 3],
      ["équipe absente", { ...organisation, team: undefined }],
      ["membre malformé", { ...organisation, team: [{ agentId: 1 }] }],
      ["bureau malformé", { ...organisation, offices: [{ officeId: "o" }] }],
      ["profondeur absente", { ...organisation, sourceDepth: undefined }],
      ["budget d'un mauvais type", { ...organisation, remainingTaskCreations: "5" }],
    ])("est « indisponible » si le contexte est mal formé : %s", async (_label, bad) => {
      expect(await claim(bad)).toEqual(unavailable);
    });
  });

  it("accepte une liste vide", async () => {
    const { fetchFn } = fakeFetch(() => json(200, { assignments: [] }));
    expect(await new HttpOrganisationApi(fetchFn).claimTasks(1)).toEqual({ ok: true, value: [] });
  });

  it("ne garde que les champs du protocole", async () => {
    const { fetchFn } = fakeFetch(() =>
      json(200, { assignments: [{ ...assignmentDto, extra: 1 }] }),
    );
    expect(await new HttpOrganisationApi(fetchFn).claimTasks(1)).toEqual({
      ok: true,
      value: [assignmentDto],
    });
  });

  it.each([
    ["sans liste", {}],
    ["affectation non objet", { assignments: [3] }],
    ["taskId manquant", { assignments: [{ ...assignmentDto, taskId: undefined }] }],
    ["attemptId manquant", { assignments: [{ ...assignmentDto, attemptId: 4 }] }],
    ["agent manquant", { assignments: [{ ...assignmentDto, agent: null }] }],
    [
      "politique d'approbation inconnue",
      { assignments: [{ ...assignmentDto, agent: { ...assignmentDto.agent, toolApproval: "x" } }] },
    ],
    [
      "outils non textuels",
      { assignments: [{ ...assignmentDto, agent: { ...assignmentDto.agent, allowedTools: [1] } }] },
    ],
    ["dossier manquant", { assignments: [{ ...assignmentDto, workingDirectory: 1 }] }],
    ["prompt manquant", { assignments: [{ ...assignmentDto, prompt: null }] }],
    ["doublon de tâche", { assignments: [assignmentDto, assignmentDto] }],
  ])("est « indisponible » si la réponse est mal formée : %s", async (_label, body) => {
    const { fetchFn } = fakeFetch(() => json(200, body));
    expect(await new HttpOrganisationApi(fetchFn).claimTasks(1)).toEqual(unavailable);
  });

  it("est « indisponible » sur 5xx ou réseau ; un refus 400 est rapporté", async () => {
    const server = fakeFetch(() => json(503, {}));
    expect(await new HttpOrganisationApi(server.fetchFn).claimTasks(1)).toEqual(unavailable);
    const failing: FetchLike = async () => {
      throw new TypeError("réseau");
    };
    expect(await new HttpOrganisationApi(failing).claimTasks(1)).toEqual(unavailable);
    const bad = fakeFetch(() =>
      json(400, { error: { code: "bad_request", message: "Requête invalide." } }),
    );
    expect(await new HttpOrganisationApi(bad.fetchFn).claimTasks(0)).toMatchObject({
      ok: false,
      error: { kind: "rejected", code: "bad_request" },
    });
  });
});

describe("HttpOrganisationApi — réconciliation des tâches en cours (#56)", () => {
  const alive = [{ taskId: TASK, attemptId: ATTEMPT }];

  it("POST /api/tasks/reconcile { alive } et renvoie les tâches perdues", async () => {
    const { fetchFn, calls } = fakeFetch(() => json(200, { lost: [TASK] }));
    const result = await new HttpOrganisationApi(fetchFn).reconcile(alive);
    expect(calls[0]?.url).toBe("/api/tasks/reconcile");
    expect(calls[0]?.init.method).toBe("POST");
    expect(bodyOf(calls[0])).toEqual({ alive });
    expect(result).toEqual({ ok: true, value: { lost: [TASK] } });
  });

  it.each([
    ["sans liste", {}],
    ["identifiant non textuel", { lost: [1] }],
    ["liste non tableau", { lost: "x" }],
  ])("est « indisponible » si la réponse est mal formée : %s", async (_label, body) => {
    const { fetchFn } = fakeFetch(() => json(200, body));
    expect(await new HttpOrganisationApi(fetchFn).reconcile(alive)).toEqual(unavailable);
  });

  it("est « indisponible » sur 5xx ou réseau", async () => {
    const server = fakeFetch(() => json(500, {}));
    expect(await new HttpOrganisationApi(server.fetchFn).reconcile([])).toEqual(unavailable);
  });
});

const taskDto = {
  id: TASK,
  title: "Écrire",
  description: "Un texte",
  status: "review",
  officeId: officeDto.id,
  agentId: agentDto.id,
  groupId: null,
  result: "fait",
  resultTruncated: false,
  failure: null,
  usage,
  feedback: "Plus court.",
  reviewedResult: "avant",
  reviewedResultTruncated: true,
  pausedAt: null,
  pendingQuestion: null,
  exchanges: [],
  ceoDecision: null,
  routine: null,
  createdAt: 10,
  updatedAt: 20,
  extra: "ignoré",
};
const ROUTINE_ID = "00000000-0000-4000-8000-0000000000b1";
const taskEntity = {
  id: TASK,
  title: "Écrire",
  description: "Un texte",
  status: "review",
  officeId: officeDto.id,
  agentId: agentDto.id,
  groupId: null,
  result: "fait",
  resultTruncated: false,
  failure: null,
  usage,
  feedback: "Plus court.",
  reviewedResult: "avant",
  reviewedResultTruncated: true,
  pausedAt: null,
  pendingQuestion: null,
  exchanges: [],
  ceoDecision: null,
  routine: null,
  createdByAgent: null,
  completedAt: null,
  createdAt: 10,
  updatedAt: 20,
};

describe("HttpOrganisationApi — tâches (#10)", () => {
  it("liste les tâches (sans tentative) : GET /api/tasks, page par page jusqu'à la dernière", async () => {
    const second = {
      ...taskDto,
      id: "55555555-5555-4555-8555-555555555555",
      status: "backlog",
      agentId: null,
    };
    const pages = [
      json(200, { tasks: [taskDto], nextOffset: 1 }),
      json(200, { tasks: [second], nextOffset: null }),
    ];
    const { fetchFn, calls } = fakeFetch(() => pages.shift()!);
    const result = await new HttpOrganisationApi(fetchFn).listTasks();
    expect(calls.map((call) => call.url)).toEqual([
      "/api/tasks?limit=200&offset=0",
      "/api/tasks?limit=200&offset=1",
    ]);
    expect(calls[0]?.init.cache).toBe("no-store");
    expect(result).toEqual({
      ok: true,
      value: {
        tasks: [taskEntity, { ...taskEntity, id: second.id, status: "backlog", agentId: null }],
        truncated: false,
      },
    });
    expect(result.ok && result.value.tasks[0]).not.toHaveProperty("attempt");
  });

  it("conserve un échec (failed, lost, running_elsewhere) et accepte l'absence de retour", async () => {
    const failures = [
      { kind: "failed", reason: "max_turns", message: "trop long" },
      { kind: "lost", message: "perdue", attemptId: ATTEMPT },
      { kind: "running_elsewhere", message: "tourne", since: 5 },
    ];
    const tasks = failures.map((failure, n) => ({
      ...taskDto,
      id: `5555555${n}-5555-4555-8555-555555555555`,
      status: "todo",
      failure,
      feedback: null,
    }));
    const { fetchFn } = fakeFetch(() => json(200, { tasks, nextOffset: null }));
    const result = await new HttpOrganisationApi(fetchFn).listTasks();
    expect(result.ok && result.value.tasks.map((task) => task.failure)).toEqual(failures);
  });

  it("lit la décision du CEO d'une tâche (consigne reformulée absente = null)", async () => {
    const ceoDecision = {
      agentId: agentDto.id,
      reason: "Elle connaît le front.",
      reformulatedPrompt: "Corrige.",
      source: "ceo",
      decidedAt: 7,
    };
    const { fetchFn } = fakeFetch(() =>
      json(200, {
        tasks: [{ ...taskDto, ceoDecision }],
        nextOffset: null,
      }),
    );
    const result = await new HttpOrganisationApi(fetchFn).listTasks();
    expect(result.ok && result.value.tasks[0]?.ceoDecision).toEqual(ceoDecision);
  });

  it("lit le lien d'une tâche avec sa routine (#122) ; absent, c'est une tâche sans routine", async () => {
    const routine = { routineId: ROUTINE_ID, dueAt: 7_000, manual: false };
    const { fetchFn } = fakeFetch(() =>
      json(200, {
        tasks: [
          { ...taskDto, routine },
          { ...taskDto, id: "00000000-0000-4000-8000-0000000000c2", routine: undefined },
        ],
        nextOffset: null,
      }),
    );
    const result = await new HttpOrganisationApi(fetchFn).listTasks();
    expect(result.ok && result.value.tasks.map((task) => task.routine)).toEqual([routine, null]);
  });

  it("lit la trace d'une tâche créée par un agent (#212) ; absente, c'est une tâche ordinaire", async () => {
    const createdByAgent = {
      agentId: agentDto.id,
      sourceTaskId: ROUTINE_ID,
      depth: 1,
      requestId: "req-1",
    };
    const { fetchFn } = fakeFetch(() =>
      json(200, {
        tasks: [
          { ...taskDto, createdByAgent },
          { ...taskDto, id: "00000000-0000-4000-8000-0000000000c3" },
        ],
        nextOffset: null,
      }),
    );
    const result = await new HttpOrganisationApi(fetchFn).listTasks();
    expect(result.ok && result.value.tasks.map((task) => task.createdByAgent)).toEqual([
      createdByAgent,
      null,
    ]);
  });

  it.each([
    ["statut inconnu", { ...taskDto, status: "bizarre" }],
    ["trace d'agent malformée", { ...taskDto, createdByAgent: { agentId: 3 } }],
    [
      "trace d'agent sans profondeur",
      { ...taskDto, createdByAgent: { agentId: "a", sourceTaskId: "s", requestId: "r" } },
    ],
    ["lien de routine malformé", { ...taskDto, routine: { routineId: 3 } }],
    ["lien de routine sans échéance", { ...taskDto, routine: { routineId: "r", manual: true } }],
    ["décision du CEO absente", { ...taskDto, ceoDecision: undefined }],
    ["décision du CEO malformée", { ...taskDto, ceoDecision: { agentId: 3 } }],
    [
      "décision du CEO sans justification",
      { ...taskDto, ceoDecision: { agentId: "a", reformulatedPrompt: null, decidedAt: 1 } },
    ],
    ["retour absent", { ...taskDto, feedback: undefined }],
    ["résultat relu absent", { ...taskDto, reviewedResult: undefined }],
    ["résultat relu d'un mauvais type", { ...taskDto, reviewedResult: 3 }],
    ["troncature du résultat relu absente", { ...taskDto, reviewedResultTruncated: undefined }],
    ["agent d'un mauvais type", { ...taskDto, agentId: 3 }],
    ["échec malformé", { ...taskDto, failure: { kind: "failed" } }],
    ["consommation malformée", { ...taskDto, usage: { inputTokens: "1" } }],
  ])("réponse mal formée (%s) : indisponible", async (_name, bad) => {
    const { fetchFn } = fakeFetch(() => json(200, { tasks: [bad], nextOffset: null }));
    expect(await new HttpOrganisationApi(fetchFn).listTasks()).toEqual(unavailable);
  });

  it("au-delà de 50 pages : les tâches chargées sont renvoyées, signalées comme tronquées", async () => {
    let page = 0;
    const { fetchFn, calls } = fakeFetch(() => {
      const n = page++;
      const task = {
        ...taskDto,
        id: `5555${String(n).padStart(4, "0")}-5555-4555-8555-555555555555`,
      };
      return json(200, { tasks: [task], nextOffset: n + 1 });
    });
    const result = await new HttpOrganisationApi(fetchFn).listTasks();
    expect(calls).toHaveLength(50);
    expect(result.ok && result.value.truncated).toBe(true);
    expect(result.ok && result.value.tasks).toHaveLength(50);
  });

  it("deux tâches de même identifiant, une panne réseau ou un 5xx : indisponible", async () => {
    const dup = fakeFetch(() => json(200, { tasks: [taskDto, taskDto], nextOffset: null }));
    expect(await new HttpOrganisationApi(dup.fetchFn).listTasks()).toEqual(unavailable);
    const server = fakeFetch(() => json(500, {}));
    expect(await new HttpOrganisationApi(server.fetchFn).listTasks()).toEqual(unavailable);
  });

  it("crée une tâche : POST /api/tasks ; sans agent, la tâche renvoyée est dans le backlog", async () => {
    const created = { ...taskDto, status: "backlog", agentId: null, feedback: null };
    const { fetchFn, calls } = fakeFetch(() => json(201, { task: created }));
    const result = await new HttpOrganisationApi(fetchFn).createTask({
      officeId: officeDto.id,
      title: "Écrire",
      description: "Un texte",
    });
    expect(calls[0]?.url).toBe("/api/tasks");
    expect(calls[0]?.init.method).toBe("POST");
    expect(bodyOf(calls[0])).toEqual({
      officeId: officeDto.id,
      title: "Écrire",
      description: "Un texte",
    });
    expect(result).toMatchObject({ ok: true, value: { status: "backlog", agentId: null } });
  });

  it("crée une tâche avec un agent : l'agent part dans le corps", async () => {
    const { fetchFn, calls } = fakeFetch(() => json(201, { task: { ...taskDto, status: "todo" } }));
    await new HttpOrganisationApi(fetchFn).createTask({
      officeId: officeDto.id,
      title: "Écrire",
      description: "",
      agentId: agentDto.id,
    });
    expect(bodyOf(calls[0])).toMatchObject({ agentId: agentDto.id });
  });

  it("modifie titre et description : PATCH /api/tasks/:id", async () => {
    const { fetchFn, calls } = fakeFetch(() => json(200, { task: taskDto }));
    const result = await new HttpOrganisationApi(fetchFn).updateTask(TASK, { title: "Neuf" });
    expect(calls[0]?.url).toBe(`/api/tasks/${TASK}`);
    expect(calls[0]?.init.method).toBe("PATCH");
    expect(bodyOf(calls[0])).toEqual({ title: "Neuf" });
    expect(result).toEqual({ ok: true, value: taskEntity });
  });

  it("affecte (PATCH agentId) et désaffecte (PATCH agentId null)", async () => {
    const { fetchFn, calls } = fakeFetch(() => json(200, { task: taskDto }));
    const api = new HttpOrganisationApi(fetchFn);
    await api.assignTask(TASK, agentDto.id);
    await api.unassignTask(TASK);
    expect(calls.map((call) => [call.url, call.init.method, bodyOf(call)])).toEqual([
      [`/api/tasks/${TASK}`, "PATCH", { agentId: agentDto.id }],
      [`/api/tasks/${TASK}`, "PATCH", { agentId: null }],
    ]);
  });

  it("change le statut : POST /api/tasks/:id/transitions, avec le retour pour rework", async () => {
    const { fetchFn, calls } = fakeFetch(() => json(200, { task: taskDto }));
    const api = new HttpOrganisationApi(fetchFn);
    await api.changeTaskStatus(TASK, { action: "approve" });
    await api.changeTaskStatus(TASK, { action: "rework", feedback: "Plus court." });
    await api.changeTaskStatus(TASK, { action: "rework" });
    await api.changeTaskStatus(TASK, { action: "reset" });
    await api.changeTaskStatus(TASK, { action: "retry" });
    expect(calls.every((call) => call.url === `/api/tasks/${TASK}/transitions`)).toBe(true);
    expect(calls.every((call) => call.init.method === "POST")).toBe(true);
    expect(calls.map(bodyOf)).toEqual([
      { action: "approve" },
      { action: "rework", feedback: "Plus court." },
      { action: "rework" },
      { action: "reset" },
      { action: "retry" },
    ]);
  });

  it("supprime une tâche : DELETE, réponse 204", async () => {
    const { fetchFn, calls } = fakeFetch(() => new Response(null, { status: 204 }));
    const result = await new HttpOrganisationApi(fetchFn).deleteTask(TASK);
    expect(calls[0]?.url).toBe(`/api/tasks/${TASK}`);
    expect(calls[0]?.init.method).toBe("DELETE");
    expect(result).toEqual({ ok: true, value: undefined });
  });

  it("refus (transition interdite, tâche en cours…) : code, message et champ de l'API", async () => {
    const { fetchFn } = fakeFetch(() =>
      json(409, {
        error: { code: "task_in_progress", message: "Une tâche en cours reste à son agent." },
      }),
    );
    const api = new HttpOrganisationApi(fetchFn);
    const expected = {
      ok: false,
      error: {
        kind: "rejected",
        code: "task_in_progress",
        message: "Une tâche en cours reste à son agent.",
      },
    };
    expect(await api.unassignTask(TASK)).toEqual(expected);
    expect(await api.assignTask(TASK, agentDto.id)).toEqual(expected);
    expect(await api.updateTask(TASK, { title: "x" })).toEqual(expected);
    expect(await api.changeTaskStatus(TASK, { action: "approve" })).toEqual(expected);
    expect(await api.deleteTask(TASK)).toEqual(expected);
    expect(await api.createTask({ officeId: "o", title: "t", description: "" })).toEqual(expected);
  });

  it("5xx, réseau ou réponse de succès illisible : indisponible", async () => {
    const server = fakeFetch(() => json(500, {}));
    const failing: FetchLike = async () => {
      throw new TypeError("réseau");
    };
    const garbage = fakeFetch(() => json(200, { task: { id: 3 } }));
    for (const fetchFn of [server.fetchFn, failing, garbage.fetchFn]) {
      const api = new HttpOrganisationApi(fetchFn);
      expect(await api.updateTask(TASK, { title: "x" })).toEqual(unavailable);
      expect(await api.changeTaskStatus(TASK, { action: "approve" })).toEqual(unavailable);
    }
    expect(await new HttpOrganisationApi(server.fetchFn).deleteTask(TASK)).toEqual(unavailable);
  });
});

describe("HttpOrganisationApi — catalogue personnel (#13)", () => {
  const profileDto = {
    id: "33333333-3333-4333-8333-333333333333",
    category: "custom",
    createdByUser: true,
    jobTitle: "Relectrice",
    pronoun: "il",
    description: "Tu relis.",
    capabilities: ["read", "edit"],
    recommendedModel: "haiku",
    draft: {
      name: "Léa",
      role: "Relectrice",
      systemPrompt: "Tu relis.",
      allowedTools: ["Read"],
      requestableTools: ["Edit", "Write"],
      toolApproval: "ask_always",
      model: "haiku",
      appearance: { color: "#3b82f6" },
    },
  };
  const request = {
    name: "Léa",
    jobTitle: "Relectrice",
    instructions: "Tu relis.",
    capabilities: ["read", "edit"] as const,
    model: "haiku" as const,
    color: "#3b82f6",
  };

  it("lit le catalogue fusionné (GET /api/catalogue)", async () => {
    const { fetchFn, calls } = fakeFetch(() => json(200, { profiles: [profileDto] }));
    const result = await new HttpOrganisationApi(fetchFn).listCatalogue();
    expect(calls[0]?.url).toBe("/api/catalogue");
    expect(result).toEqual({ ok: true, value: [profileDto] });
  });

  it("lit le modèle conseillé ; absent ou inconnu : le modèle par défaut (#125)", async () => {
    const without: Record<string, unknown> = { ...profileDto };
    delete without.recommendedModel;
    const { fetchFn } = fakeFetch(() =>
      json(200, {
        profiles: [
          { ...profileDto, recommendedModel: "opus" },
          { ...without, id: "33333333-3333-4333-8333-333333333334" },
          {
            ...profileDto,
            id: "33333333-3333-4333-8333-333333333335",
            recommendedModel: "claude-x",
          },
        ],
      }),
    );
    const result = await new HttpOrganisationApi(fetchFn).listCatalogue();
    expect(result.ok && result.value.map((profile) => profile.recommendedModel)).toEqual([
      "opus",
      "default",
      "default",
    ]);
  });

  it("ignore un profil dont les capacités sont inconnues ou les outils à demander mal formés (#69)", async () => {
    const bad = [
      { ...profileDto, capabilities: ["teleport"] },
      { ...profileDto, capabilities: "read" },
      { ...profileDto, capabilities: undefined },
      { ...profileDto, draft: { ...profileDto.draft, requestableTools: [1] } },
    ];
    const { fetchFn } = fakeFetch(() => json(200, { profiles: [...bad, profileDto] }));
    expect(await new HttpOrganisationApi(fetchFn).listCatalogue()).toEqual({
      ok: true,
      value: [profileDto],
    });
  });

  it("est « indisponible » si la réponse n'est pas une liste", async () => {
    const { fetchFn } = fakeFetch(() => json(200, { profiles: "x" }));
    expect(await new HttpOrganisationApi(fetchFn).listCatalogue()).toEqual(unavailable);
  });

  it("ignore un profil invalide sans rendre tout le catalogue indisponible", async () => {
    const { fetchFn } = fakeFetch(() =>
      json(200, { profiles: [{ ...profileDto, draft: null }, profileDto] }),
    );
    expect(await new HttpOrganisationApi(fetchFn).listCatalogue()).toEqual({
      ok: true,
      value: [profileDto],
    });
  });

  it("crée un profil (POST /api/catalogue) et renvoie son profil de catalogue", async () => {
    const { fetchFn, calls } = fakeFetch(() => json(201, { profile: profileDto }));
    const result = await new HttpOrganisationApi(fetchFn).createCustomProfile(request);
    expect(calls[0]?.url).toBe("/api/catalogue");
    expect(calls[0]?.init.method).toBe("POST");
    expect(JSON.parse(String(calls[0]?.init.body))).toEqual(request);
    expect(result).toEqual({ ok: true, value: profileDto });
  });

  it("renvoie le refus 422 avec son champ", async () => {
    const { fetchFn } = fakeFetch(() =>
      json(422, { error: { code: "invalid", message: "Nom invalide.", field: "name" } }),
    );
    expect(await new HttpOrganisationApi(fetchFn).createCustomProfile(request)).toEqual({
      ok: false,
      error: { kind: "rejected", code: "invalid", message: "Nom invalide.", field: "name" },
    });
  });
});

describe("HttpOrganisationApi : outils à demander d'un agent (#69)", () => {
  it("lit la liste d'un agent, vide comprise ; absente, elle reste absente", async () => {
    const read = async (dto: object) => {
      const { fetchFn } = fakeFetch(() => json(200, { agents: [dto] }));
      const result = await new HttpOrganisationApi(fetchFn).listAgents();
      if (!result.ok) throw new Error("lecture attendue");
      return result.value[0]!;
    };
    expect((await read({ ...agentDto, requestableTools: ["Edit"] })).requestableTools).toEqual([
      "Edit",
    ]);
    expect((await read({ ...agentDto, requestableTools: [] })).requestableTools).toEqual([]);
    expect(await read(agentDto)).not.toHaveProperty("requestableTools");
  });

  it("est « indisponible » si la liste n'est pas une liste de textes", async () => {
    for (const requestableTools of [[1], "Edit", null]) {
      const { fetchFn } = fakeFetch(() =>
        json(200, { agents: [{ ...agentDto, requestableTools }] }),
      );
      expect(await new HttpOrganisationApi(fetchFn).listAgents()).toEqual(unavailable);
    }
  });

  it("n'envoie que le profil à l'embauche (jamais de fiche ni de liste), et garde la liste dans l'affectation réclamée", async () => {
    const hire = fakeFetch(() => json(201, { agent: agentDto }));
    const request = { profileId: "frontend-developer", model: "", officeId: officeDto.id };
    await new HttpOrganisationApi(hire.fetchFn).hireAgent(request);
    expect(JSON.parse(String(hire.calls[0]?.init.body))).toEqual(request);

    const withList = {
      ...assignmentDto,
      agent: { ...assignmentDto.agent, requestableTools: ["Edit"] },
    };
    const claim = fakeFetch(() => json(200, { assignments: [withList] }));
    expect(await new HttpOrganisationApi(claim.fetchFn).claimTasks(1)).toEqual({
      ok: true,
      value: [withList],
    });
    const bad = fakeFetch(() =>
      json(200, {
        assignments: [
          { ...assignmentDto, agent: { ...assignmentDto.agent, requestableTools: [1] } },
        ],
      }),
    );
    expect(await new HttpOrganisationApi(bad.fetchFn).claimTasks(1)).toEqual(unavailable);
  });
});

describe("HttpOrganisationApi : type du bureau et de l'agent (#87)", () => {
  it("lit le bureau du CEO et l'agent CEO", async () => {
    const office = await new HttpOrganisationApi(
      fakeFetch(() => json(200, { offices: [{ ...officeDto, kind: "ceo" }] })).fetchFn,
    ).listOffices();
    expect(office.ok && office.value[0]?.kind).toBe("ceo");
    const agents = await new HttpOrganisationApi(
      fakeFetch(() => json(200, { agents: [{ ...agentDto, kind: "ceo" }] })).fetchFn,
    ).listAgents();
    expect(agents.ok && agents.value[0]?.kind).toBe("ceo");
  });

  it("est « indisponible » sur un type d'agent inconnu ou absent", async () => {
    for (const kind of ["chef", undefined]) {
      const { fetchFn } = fakeFetch(() => json(200, { agents: [{ ...agentDto, kind }] }));
      expect(await new HttpOrganisationApi(fetchFn).listAgents()).toEqual(unavailable);
    }
  });
});

describe("HttpOrganisationApi — répartition par le CEO (#88)", () => {
  const request = { agentId: agentDto.id, reason: "Elle fait le front." };
  const ceoDecision = {
    agentId: agentDto.id,
    reason: "Elle fait le front.",
    reformulatedPrompt: "Corrige.",
    source: "ceo",
    decidedAt: 9,
  };

  it("confie une tâche : POST /api/tasks/:id/ceo-assignment avec la décision, renvoie la tâche", async () => {
    const { fetchFn, calls } = fakeFetch(() => json(200, { task: { ...taskDto, ceoDecision } }));
    const result = await new HttpOrganisationApi(fetchFn).assignTaskFromCeo(TASK, {
      ...request,
      reformulatedPrompt: "Corrige.",
    });
    expect(calls[0]?.url).toBe(`/api/tasks/${TASK}/ceo-assignment`);
    expect(calls[0]?.init.method).toBe("POST");
    expect(bodyOf(calls[0])).toEqual({ ...request, reformulatedPrompt: "Corrige." });
    expect(result).toMatchObject({ ok: true, value: { id: TASK, ceoDecision } });
  });

  it("envoie la source quand elle est donnée (choix de l'utilisateur), sinon la clé est absente", async () => {
    const { fetchFn, calls } = fakeFetch(() => json(200, { task: taskDto }));
    await new HttpOrganisationApi(fetchFn).assignTaskFromCeo(TASK, { ...request, source: "user" });
    expect(bodyOf(calls[0])).toEqual({ ...request, source: "user" });
  });

  it("lit la source de la décision ; une source inconnue ou absente rend la tâche illisible", async () => {
    const withSource = fakeFetch(() =>
      json(200, {
        tasks: [{ ...taskDto, ceoDecision: { ...ceoDecision, source: "user" } }],
        nextOffset: null,
      }),
    );
    const read = await new HttpOrganisationApi(withSource.fetchFn).listTasks();
    expect(read.ok && read.value.tasks[0]?.ceoDecision?.source).toBe("user");
    for (const source of ["robot", undefined]) {
      const bad = fakeFetch(() =>
        json(200, {
          tasks: [{ ...taskDto, ceoDecision: { ...ceoDecision, source } }],
          nextOffset: null,
        }),
      );
      expect(await new HttpOrganisationApi(bad.fetchFn).listTasks()).toEqual(unavailable);
    }
  });

  it("sans consigne reformulée, la clé n'est pas envoyée", async () => {
    const { fetchFn, calls } = fakeFetch(() => json(200, { task: taskDto }));
    await new HttpOrganisationApi(fetchFn).assignTaskFromCeo(TASK, request);
    expect(bodyOf(calls[0])).toEqual(request);
  });

  it("rend le refus de l'API (409 task_not_with_ceo) avec son message", async () => {
    const { fetchFn } = fakeFetch(() =>
      json(409, { error: { code: "task_not_with_ceo", message: "Pas au CEO." } }),
    );
    expect(await new HttpOrganisationApi(fetchFn).assignTaskFromCeo(TASK, request)).toMatchObject({
      ok: false,
      error: { kind: "rejected", code: "task_not_with_ceo", message: "Pas au CEO." },
    });
  });

  it("réponse sans tâche, 5xx ou panne réseau : indisponible", async () => {
    const empty = fakeFetch(() => json(200, {}));
    expect(await new HttpOrganisationApi(empty.fetchFn).assignTaskFromCeo(TASK, request)).toEqual(
      unavailable,
    );
    const server = fakeFetch(() => json(500, {}));
    expect(await new HttpOrganisationApi(server.fetchFn).assignTaskFromCeo(TASK, request)).toEqual(
      unavailable,
    );
  });

  const member = {
    agentId: agentDto.id,
    name: "Camille",
    role: "Dev front",
    officeId: officeDto.id,
    officeName: "Studio Web",
    project: "site",
    busy: false,
    extra: "ignoré",
  };
  const { extra: _extra, ...memberEntity } = member;
  void _extra;

  it("lit l'équipe : GET /api/ceo/team sans cache", async () => {
    const { fetchFn, calls } = fakeFetch(() => json(200, { team: [member] }));
    const result = await new HttpOrganisationApi(fetchFn).listCeoTeam();
    expect(calls[0]?.url).toBe("/api/ceo/team");
    expect(calls[0]?.init.cache).toBe("no-store");
    expect(result).toEqual({ ok: true, value: [memberEntity] });
  });

  it("équipe vide acceptée", async () => {
    const { fetchFn } = fakeFetch(() => json(200, { team: [] }));
    expect(await new HttpOrganisationApi(fetchFn).listCeoTeam()).toEqual({ ok: true, value: [] });
  });

  it.each([
    ["sans liste", {}],
    ["busy absent", { team: [{ ...member, busy: undefined }] }],
    ["nom d'un mauvais type", { team: [{ ...member, name: 3 }] }],
    ["agent en double", { team: [member, member] }],
  ])("équipe mal formée (%s) : indisponible", async (_name, body) => {
    const { fetchFn } = fakeFetch(() => json(200, body));
    expect(await new HttpOrganisationApi(fetchFn).listCeoTeam()).toEqual(unavailable);
  });
});

describe("HttpOrganisationApi : modèle de l'agent (#125)", () => {
  const AGENT = "55555555-5555-4555-8555-555555555555";
  const agentDto = {
    id: AGENT,
    kind: "hired",
    name: "Ada",
    role: "Dev",
    systemPrompt: "",
    allowedTools: [],
    toolApproval: "ask_always",
    model: "opus",
    appearance: { color: "#112233" },
    officeId: null,
    toolAccess: { mode: "inherit" },
    createdAt: 1,
    updatedAt: 2,
  };

  it.each([
    ["opus", "opus"],
    ["default", ""],
  ] as const)("change le modèle (PATCH /api/agents/:id) : %s envoie %j", async (choice, sent) => {
    const { fetchFn, calls } = fakeFetch(() => json(200, { agent: agentDto }));
    const result = await new HttpOrganisationApi(fetchFn).changeAgentModel(AGENT, choice);
    expect(calls[0]?.url).toBe(`/api/agents/${AGENT}`);
    expect(calls[0]?.init.method).toBe("PATCH");
    expect(JSON.parse(String(calls[0]?.init.body))).toEqual({ model: sent });
    expect(result.ok && result.value.model).toBe("opus");
  });

  it("renvoie le refus avec son champ, et « indisponible » si le serveur l'est", async () => {
    const refused = fakeFetch(() =>
      json(404, { error: { code: "not_found", message: "Agent introuvable." } }),
    );
    expect(await new HttpOrganisationApi(refused.fetchFn).changeAgentModel(AGENT, "opus")).toEqual({
      ok: false,
      error: { kind: "rejected", code: "not_found", message: "Agent introuvable." },
    });
    const down = fakeFetch(() => json(500, {}));
    expect(await new HttpOrganisationApi(down.fetchFn).changeAgentModel(AGENT, "opus")).toEqual(
      unavailable,
    );
  });
});

describe("HttpOrganisationApi : restreindre un agent (#185)", () => {
  const AGENT = "55555555-5555-4555-8555-555555555555";
  it("POST /api/agents/:id/restriction avec les capacités, renvoie l'agent", async () => {
    const { fetchFn, calls } = fakeFetch(() => json(200, { agent: agentDto }));
    const result = await new HttpOrganisationApi(fetchFn).restrictAgent(AGENT, ["read", "edit"]);
    expect(calls[0]?.url).toBe(`/api/agents/${AGENT}/restriction`);
    expect(calls[0]?.init.method).toBe("POST");
    expect(JSON.parse(String(calls[0]?.init.body))).toEqual({ capabilities: ["read", "edit"] });
    expect(result.ok && result.value.id).toBe(agentDto.id);
  });

  it("renvoie le refus (déjà restreint) et « indisponible » si le serveur l'est", async () => {
    const refused = fakeFetch(() =>
      json(409, { error: { code: "agent_already_restricted", message: "Déjà restreint." } }),
    );
    expect(await new HttpOrganisationApi(refused.fetchFn).restrictAgent(AGENT, ["read"])).toEqual({
      ok: false,
      error: { kind: "rejected", code: "agent_already_restricted", message: "Déjà restreint." },
    });
    const down = fakeFetch(() => json(500, {}));
    expect(await new HttpOrganisationApi(down.fetchFn).restrictAgent(AGENT, ["read"])).toEqual(
      unavailable,
    );
  });
});

describe("HttpOrganisationApi : droits d'un agent restreint", () => {
  const AGENT = "55555555-5555-4555-8555-555555555555";
  const levels = { read: "auto", edit: "ask", web: "never", commands: "auto" } as const;

  it("PUT /api/agents/:id/permissions avec les niveaux, renvoie l'agent", async () => {
    const { fetchFn, calls } = fakeFetch(() => json(200, { agent: agentDto }));
    const result = await new HttpOrganisationApi(fetchFn).setAgentPermissions(AGENT, levels);
    expect(calls[0]?.url).toBe(`/api/agents/${AGENT}/permissions`);
    expect(calls[0]?.init.method).toBe("PUT");
    expect(JSON.parse(String(calls[0]?.init.body))).toEqual({ levels });
    expect(result.ok && result.value.id).toBe(agentDto.id);
  });

  it("renvoie le refus et « indisponible » si le serveur l'est", async () => {
    const refused = fakeFetch(() =>
      json(409, { error: { code: "agent_not_restricted", message: "Non restreint." } }),
    );
    expect(
      await new HttpOrganisationApi(refused.fetchFn).setAgentPermissions(AGENT, levels),
    ).toEqual({
      ok: false,
      error: { kind: "rejected", code: "agent_not_restricted", message: "Non restreint." },
    });
    const down = fakeFetch(() => json(500, {}));
    expect(await new HttpOrganisationApi(down.fetchFn).setAgentPermissions(AGENT, levels)).toEqual(
      unavailable,
    );
  });
});

describe("HttpOrganisationApi : « Toujours autoriser » et connecteurs retirés (#207, #290)", () => {
  const AGENT = "55555555-5555-4555-8555-555555555555";

  it("une affectation ne porte plus de niveaux de connecteur : un champ hérité est ignoré", async () => {
    const legacy = {
      ...assignmentDto,
      agent: { ...assignmentDto.agent, connectorLevels: { atlassian: "auto" } },
    };
    const claim = fakeFetch(() => json(200, { assignments: [legacy] }));
    const result = await new HttpOrganisationApi(claim.fetchFn).claimTasks(1);
    expect(result).toEqual({ ok: true, value: [assignmentDto] });
  });

  it("PUT permissions n'envoie jamais de niveaux de connecteur", async () => {
    const { fetchFn, calls } = fakeFetch(() => json(200, { agent: agentDto }));
    const levels = { read: "auto", edit: "ask", web: "never", commands: "ask" } as const;
    await new HttpOrganisationApi(fetchFn).setAgentPermissions(AGENT, levels, { deploy: "auto" });
    expect(JSON.parse(String(calls[0]?.init.body))).toEqual({
      levels,
      skillLevels: { deploy: "auto" },
    });
  });

  it("POST always-allow avec l'outil, renvoie l'agent et le droit accordé", async () => {
    const { fetchFn, calls } = fakeFetch(() =>
      json(200, {
        agent: agentDto,
        grant: { kind: "connector", server: "atlassian", level: "auto" },
      }),
    );
    const result = await new HttpOrganisationApi(fetchFn).alwaysAllow(
      AGENT,
      "mcp__atlassian__getJiraIssue",
    );
    expect(calls[0]?.url).toBe(`/api/agents/${AGENT}/permissions/always-allow`);
    expect(calls[0]?.init.method).toBe("POST");
    expect(JSON.parse(String(calls[0]?.init.body))).toEqual({
      tool: "mcp__atlassian__getJiraIssue",
    });
    expect(result).toMatchObject({
      ok: true,
      value: { grant: { kind: "connector", server: "atlassian", level: "auto" } },
    });
  });

  it("POST always-allow : droit de capacité", async () => {
    const { fetchFn } = fakeFetch(() =>
      json(200, {
        agent: agentDto,
        grant: { kind: "capability", capability: "commands", level: "auto" },
      }),
    );
    expect(await new HttpOrganisationApi(fetchFn).alwaysAllow(AGENT, "Bash")).toMatchObject({
      ok: true,
      value: { grant: { kind: "capability", capability: "commands" } },
    });
  });

  it("POST always-allow : le refus du serveur est rendu avec son code", async () => {
    const { fetchFn } = fakeFetch(() =>
      json(409, { error: { code: "ceo_locked", message: "Verrouillé." } }),
    );
    expect(await new HttpOrganisationApi(fetchFn).alwaysAllow(AGENT, "Bash")).toEqual({
      ok: false,
      error: { kind: "rejected", code: "ceo_locked", message: "Verrouillé." },
    });
  });

  it("POST always-allow : réponse sans droit reconnu = indisponible", async () => {
    const { fetchFn } = fakeFetch(() =>
      json(200, { agent: agentDto, grant: { kind: "autre", level: "auto" } }),
    );
    expect(await new HttpOrganisationApi(fetchFn).alwaysAllow(AGENT, "Bash")).toEqual(unavailable);
  });
});

describe("HttpOrganisationApi : livrables (#124)", () => {
  const dto = {
    id: "33333333-3333-4333-8333-333333333333",
    taskId: "44444444-4444-4444-8444-444444444444",
    agentId: agentDto.id,
    officeId: officeDto.id,
    workingDirectory: "apps/web",
    path: "docs/plan.md",
    kind: "markdown",
    title: "Plan",
    bytes: 120,
    origin: "declared",
    createdAt: 7,
    extra: "ignoré",
  };
  const entity = {
    id: dto.id,
    taskId: dto.taskId,
    agentId: dto.agentId,
    officeId: dto.officeId,
    workingDirectory: "apps/web",
    path: "docs/plan.md",
    kind: "markdown",
    title: "Plan",
    bytes: 120,
    origin: "declared",
    createdAt: 7,
  };

  it("lit la galerie sans cache, avec les filtres encodés, et traduit en entités du domaine", async () => {
    const { fetchFn, calls } = fakeFetch(() => json(200, { deliverables: [dto], nextOffset: 50 }));
    const result = await new HttpOrganisationApi(fetchFn).listDeliverables({
      officeId: officeDto.id,
      kind: "markdown",
      q: "plan & co",
      taskId: dto.taskId,
      agentId: agentDto.id,
      limit: 50,
      offset: 0,
    });
    expect(calls[0]?.url).toBe(
      `/api/deliverables?officeId=${officeDto.id}&kind=markdown&q=plan+%26+co&taskId=${dto.taskId}&agentId=${agentDto.id}&limit=50&offset=0`,
    );
    expect(calls[0]?.init.cache).toBe("no-store");
    expect(result).toEqual({ ok: true, value: { deliverables: [entity], nextOffset: 50 } });
  });

  it("sans filtre : aucun paramètre ; un filtre vide est omis", async () => {
    const { fetchFn, calls } = fakeFetch(() => json(200, { deliverables: [], nextOffset: null }));
    const api = new HttpOrganisationApi(fetchFn);
    await api.listDeliverables({});
    await api.listDeliverables({ q: "", officeId: undefined });
    expect(calls.map((call) => call.url)).toEqual(["/api/deliverables", "/api/deliverables"]);
  });

  it("agent supprimé : agentId nul accepté", async () => {
    const { fetchFn } = fakeFetch(() =>
      json(200, { deliverables: [{ ...dto, agentId: null }], nextOffset: null }),
    );
    const result = await new HttpOrganisationApi(fetchFn).listDeliverables({});
    expect(result.ok && result.value.deliverables[0]?.agentId).toBeNull();
  });

  it.each([
    ["type inconnu", { ...dto, kind: "exe" }],
    ["origine inconnue", { ...dto, origin: "x" }],
    ["taille négative", { ...dto, bytes: -1 }],
    ["chemin manquant", { ...dto, path: undefined }],
    ["titre d'un mauvais type", { ...dto, title: 3 }],
  ])("réponse mal formée (%s) : indisponible", async (_name, bad) => {
    const { fetchFn } = fakeFetch(() => json(200, { deliverables: [bad], nextOffset: null }));
    expect(await new HttpOrganisationApi(fetchFn).listDeliverables({})).toEqual(unavailable);
  });

  it("réponse sans liste ou curseur invalide : indisponible", async () => {
    for (const body of [{}, { deliverables: [], nextOffset: "x" }]) {
      const { fetchFn } = fakeFetch(() => json(200, body));
      expect(await new HttpOrganisationApi(fetchFn).listDeliverables({})).toEqual(unavailable);
    }
  });

  it("erreur serveur : indisponible", async () => {
    const { fetchFn } = fakeFetch(() => json(500, {}));
    expect(await new HttpOrganisationApi(fetchFn).listDeliverables({})).toEqual(unavailable);
  });
});

describe("HttpOrganisationApi : niveaux par skill (#209)", () => {
  const AGENT = "55555555-5555-4555-8555-555555555555";
  const read = async (dto: object) => {
    const { fetchFn } = fakeFetch(() => json(200, { agents: [dto] }));
    return new HttpOrganisationApi(fetchFn).listAgents();
  };

  it("lit les niveaux ; absents, ils restent absents", async () => {
    const withLevels = await read({ ...agentDto, skillLevels: { deploy: "auto", lint: "ask" } });
    expect(withLevels.ok && withLevels.value[0]?.skillLevels).toEqual({
      deploy: "auto",
      lint: "ask",
    });
    const without = await read(agentDto);
    expect(without.ok && without.value[0]).not.toHaveProperty("skillLevels");
  });

  it("est « indisponible » si les niveaux sont mal formés", async () => {
    for (const skillLevels of [[], "auto", null, { deploy: "toujours" }, { deploy: 1 }]) {
      expect(await read({ ...agentDto, skillLevels })).toEqual(unavailable);
    }
  });

  it("relit les niveaux par skill d'une affectation, refuse une valeur inconnue", async () => {
    const withLevels = {
      ...assignmentDto,
      agent: { ...assignmentDto.agent, skillLevels: { deploy: "auto" } },
    };
    const claim = fakeFetch(() => json(200, { assignments: [withLevels] }));
    expect(await new HttpOrganisationApi(claim.fetchFn).claimTasks(1)).toEqual({
      ok: true,
      value: [withLevels],
    });
    const bad = fakeFetch(() =>
      json(200, {
        assignments: [
          { ...assignmentDto, agent: { ...assignmentDto.agent, skillLevels: { deploy: "oui" } } },
        ],
      }),
    );
    expect(await new HttpOrganisationApi(bad.fetchFn).claimTasks(1)).toEqual(unavailable);
  });

  it("PUT permissions avec seulement les niveaux de skills", async () => {
    const { fetchFn, calls } = fakeFetch(() =>
      json(200, { agent: { ...agentDto, skillLevels: { deploy: "auto" } } }),
    );
    const result = await new HttpOrganisationApi(fetchFn).setAgentPermissions(AGENT, undefined, {
      deploy: "auto",
    });
    expect(JSON.parse(String(calls[0]?.init.body))).toEqual({ skillLevels: { deploy: "auto" } });
    expect(result.ok && result.value.skillLevels).toEqual({ deploy: "auto" });
  });

  it("POST always-allow avec la skill, renvoie l'agent et le droit « skill »", async () => {
    const { fetchFn, calls } = fakeFetch(() =>
      json(200, {
        agent: { ...agentDto, skillLevels: { deploy: "auto" } },
        grant: { kind: "skill", skill: "deploy", level: "auto" },
      }),
    );
    const result = await new HttpOrganisationApi(fetchFn).alwaysAllow(AGENT, "Skill", "deploy");
    expect(JSON.parse(String(calls[0]?.init.body))).toEqual({ tool: "Skill", skill: "deploy" });
    expect(result).toMatchObject({
      ok: true,
      value: { grant: { kind: "skill", skill: "deploy", level: "auto" } },
    });
  });

  it("POST always-allow : droit « skill » mal formé = indisponible", async () => {
    const { fetchFn } = fakeFetch(() =>
      json(200, { agent: agentDto, grant: { kind: "skill", skill: "../x", level: "auto" } }),
    );
    expect(await new HttpOrganisationApi(fetchFn).alwaysAllow(AGENT, "Skill", "x")).toEqual(
      unavailable,
    );
  });
});

describe("HttpOrganisationApi — consignes de bureau (#445)", () => {
  const guideline = { id: "g-1", text: "TDD obligatoire" };
  const withGuidelines = (guidelines: unknown) => ({ ...officeDto, guidelines });
  const read = (dto: object) =>
    new HttpOrganisationApi(fakeFetch(() => json(200, { offices: [dto] })).fetchFn).listOffices();

  it("lit les consignes d'un bureau, champ par champ", async () => {
    expect(await read(withGuidelines([{ ...guideline, extra: 1 }]))).toMatchObject({
      ok: true,
      value: [{ guidelines: [guideline] }],
    });
  });

  it("un bureau reçu sans consignes (serveur plus ancien) n'en a aucune", async () => {
    expect(await read(officeDto)).toMatchObject({ ok: true, value: [{ guidelines: [] }] });
  });

  it.each([null, "TDD", [null], [{ id: "g-1" }], [{ id: 1, text: "TDD" }]])(
    "des consignes illisibles rendent la liste indisponible (%j)",
    async (guidelines) => {
      expect(await read(withGuidelines(guidelines))).toEqual(unavailable);
    },
  );

  const base = `/api/offices/a%2Fb/guidelines`;
  it.each([
    [
      "ajoute",
      "POST",
      base,
      { text: "TDD" },
      (api: HttpOrganisationApi) => api.addOfficeGuideline("a/b", "TDD"),
    ],
    [
      "modifie",
      "PATCH",
      `${base}/g%2F1`,
      { text: "TDD" },
      (api: HttpOrganisationApi) => api.reviseOfficeGuideline("a/b", "g/1", "TDD"),
    ],
    [
      "supprime",
      "DELETE",
      `${base}/g%2F1`,
      undefined,
      (api: HttpOrganisationApi) => api.removeOfficeGuideline("a/b", "g/1"),
    ],
  ])("%s une consigne et renvoie le bureau à jour", async (_label, method, url, body, write) => {
    const { fetchFn, calls } = fakeFetch(() => json(200, { office: withGuidelines([guideline]) }));
    const result = await write(new HttpOrganisationApi(fetchFn));
    expect(calls[0]?.url).toBe(url);
    expect(calls[0]?.init.method).toBe(method);
    expect(calls[0]?.init.body).toBe(body === undefined ? undefined : JSON.stringify(body));
    expect(result).toMatchObject({ ok: true, value: { guidelines: [guideline] } });
  });

  it("transmet le refus de l'API, et signale une réponse illisible ou une panne", async () => {
    const error = { code: "guideline_limit_reached", message: "Limite atteinte." };
    const call = (response: () => Response) =>
      new HttpOrganisationApi(fakeFetch(response).fetchFn).addOfficeGuideline("a", "TDD");
    expect(await call(() => json(409, { error }))).toEqual({
      ok: false,
      error: { kind: "rejected", ...error },
    });
    expect(await call(() => json(201, {}))).toEqual(unavailable);
    expect(await call(() => json(500, {}))).toEqual(unavailable);
    const api = new HttpOrganisationApi(fakeFetch(() => json(500, {})).fetchFn);
    expect(await api.reviseOfficeGuideline("a", "g", "x")).toEqual(unavailable);
    expect(await api.removeOfficeGuideline("a", "g")).toEqual(unavailable);
  });
});

describe("HttpOrganisationApi.duplicateAgent (#444)", () => {
  const request = { officeId: officeDto.id, name: "Alice", color: "#3b82f6" };

  it("envoie les choix (POST /api/agents/:id/duplicate) et renvoie la copie", async () => {
    const { fetchFn, calls } = fakeFetch(() => json(201, { agent: agentDto }));
    const result = await new HttpOrganisationApi(fetchFn).duplicateAgent("a b", request);
    expect(calls[0]?.url).toBe("/api/agents/a%20b/duplicate");
    expect(calls[0]?.init.method).toBe("POST");
    expect(JSON.parse(String(calls[0]?.init.body))).toEqual(request);
    expect(result).toEqual({ ok: true, value: agentDto });
  });

  it("renvoie le refus de l'API et « indisponible » sur une réponse de mauvaise forme", async () => {
    const taken = fakeFetch(() =>
      json(409, { error: { code: "agent_name_taken", message: "Ce nom est déjà pris." } }),
    );
    expect(await new HttpOrganisationApi(taken.fetchFn).duplicateAgent("s", request)).toEqual({
      ok: false,
      error: { kind: "rejected", code: "agent_name_taken", message: "Ce nom est déjà pris." },
    });
    const broken = fakeFetch(() => json(201, {}));
    expect(await new HttpOrganisationApi(broken.fetchFn).duplicateAgent("s", request)).toEqual(
      unavailable,
    );
  });
});

describe("HttpOrganisationApi : groupes d'agents (#414)", () => {
  const group = {
    id: "g-1",
    officeId: officeDto.id,
    name: "Devs",
    memberIds: ["a-1", "a-2"],
    createdAt: 1,
    updatedAt: 2,
  };
  const api = (respond: () => Response) => {
    const { fetchFn, calls } = fakeFetch(respond);
    return { api: new HttpOrganisationApi(fetchFn), calls };
  };

  it("lit tous les groupes en un seul appel, dans l'ordre des membres", async () => {
    const { api: client, calls } = api(() => json(200, { groups: [{ ...group, extra: 1 }] }));
    expect(await client.listGroups()).toEqual({ ok: true, value: [group] });
    expect(calls.map((call) => call.url)).toEqual(["/api/groups"]);
  });

  it.each([
    ["liste absente", {}],
    ["sans nom", { groups: [{ ...group, name: undefined }] }],
    ["membres illisibles", { groups: [{ ...group, memberIds: [1] }] }],
    ["doublon", { groups: [group, group] }],
  ])("réponse illisible (%s) : indisponible", async (_label, body) => {
    expect(await api(() => json(200, body)).api.listGroups()).toEqual(unavailable);
  });

  it("crée, modifie et supprime aux bonnes adresses", async () => {
    const { api: client, calls } = api(() => json(200, { group }));
    const draft = { name: "Devs", memberIds: ["a-1"] };
    expect(await client.createGroup("o/1", draft)).toEqual({ ok: true, value: group });
    expect(await client.updateGroup("g/1", { name: "X" })).toEqual({ ok: true, value: group });
    expect(await client.deleteGroup("g/1")).toEqual({ ok: true, value: undefined });
    expect(calls.map(({ url, init }) => [init.method, url, init.body])).toEqual([
      ["POST", "/api/offices/o%2F1/groups", JSON.stringify(draft)],
      ["PATCH", "/api/groups/g%2F1", JSON.stringify({ name: "X" })],
      ["DELETE", "/api/groups/g%2F1", undefined],
    ]);
  });

  it("un refus garde le message du serveur ; un groupe illisible est indisponible", async () => {
    const error = { code: "group_name_taken", message: "Nom pris.", field: "name" };
    expect(
      await api(() => json(409, { error })).api.createGroup("o", { name: "X", memberIds: [] }),
    ).toEqual({ ok: false, error: { kind: "rejected", ...error } });
    expect(await api(() => json(200, { group: {} })).api.updateGroup("g", { name: "X" })).toEqual(
      unavailable,
    );
  });

  it("confie une tâche à un groupe", async () => {
    const { api: client, calls } = api(() => json(500, {}));
    await client.assignTaskToGroup("t/1", "g-1");
    expect(calls[0]).toMatchObject({
      url: "/api/tasks/t%2F1",
      init: { method: "PATCH", body: JSON.stringify({ groupId: "g-1" }) },
    });
  });
});

describe("date de fin d'une tâche (#449)", () => {
  const view = toTaskView(taskFixture({ status: "done", completedAt: 42 }));

  it("lit la date de fin envoyée par le serveur", () => {
    expect(toTask(view)?.completedAt).toBe(42);
  });

  it("vaut null avec un serveur plus ancien, et refuse une valeur invalide", () => {
    expect(toTask({ ...view, completedAt: undefined })?.completedAt).toBeNull();
    expect(toTask({ ...view, completedAt: "hier" })).toBeNull();
  });
});
