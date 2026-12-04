import { describe, expect, it } from "vitest";
import { FakeClock } from "@/testing/fake-clock";
import type { RateLimiter } from "../../application/rate-limiter";
import * as handlers from "./handlers";
import { RATE_LIMITS } from "./rate-limit-policy";
import { createHttpWorld } from "./testing/http-world";

// Limitation du nombre de requêtes (#123) : par utilisateur et par classe de route, 429 +
// Retry-After au-delà, sans gêner dispatch et reconcile (appelés régulièrement).

function call(path: string, method = "GET", body?: unknown, headers: Record<string, string> = {}) {
  return new Request(`http://localhost:3000${path}`, {
    method,
    headers: {
      host: "localhost:3000",
      ...(body === undefined ? {} : { "content-type": "application/json" }),
      ...headers,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const json = async (response: Response) => (await response.json()) as Record<string, any>;

const profile = (name: string) => ({
  name,
  jobTitle: "Relecteur",
  instructions: "Tu relis.",
  capabilities: ["read"],
  model: "haiku",
  color: "#3b82f6",
});

describe("limites de départ", () => {
  it("120 par minute et par utilisateur ; dispatch et reconcile plus larges ; créations plus strictes", () => {
    expect(RATE_LIMITS.standard).toEqual({ limit: 120, windowMs: 60_000 });
    expect(RATE_LIMITS.polling.limit).toBeGreaterThan(RATE_LIMITS.standard.limit);
    expect(RATE_LIMITS.creation.limit).toBeLessThan(RATE_LIMITS.standard.limit);
    expect(RATE_LIMITS.creation.windowMs).toBe(60_000);
  });
});

describe("429 au-delà de la limite", () => {
  it("répond 429 avec Retry-After et la forme d'erreur habituelle, sans exécuter la requête", async () => {
    const world = createHttpWorld({ clock: new FakeClock(125_000) });
    const { limit } = RATE_LIMITS.standard;
    for (let i = 0; i < limit; i += 1) {
      expect((await handlers.listOffices(call("/api/offices"), world.deps)).status).toBe(200);
    }
    const response = await handlers.listOffices(call("/api/offices"), world.deps);
    expect(response.status).toBe(429);
    expect(response.headers.get("retry-after")).toBe("55");
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await json(response)).toEqual({
      error: { code: "rate_limited", message: expect.stringMatching(/trop de requêtes/i) },
    });
  });

  it("le compteur est propre à chaque utilisateur", async () => {
    const world = createHttpWorld({ clock: new FakeClock(125_000) });
    for (let i = 0; i <= RATE_LIMITS.standard.limit; i += 1) {
      await handlers.listOffices(call("/api/offices"), world.deps);
    }
    expect((await handlers.listOffices(call("/api/offices"), world.deps)).status).toBe(429);
    world.currentUser.signIn("autre-utilisateur");
    expect((await handlers.listOffices(call("/api/offices"), world.deps)).status).toBe(200);
  });

  it("la limite se renouvelle à la fenêtre suivante", async () => {
    const clock = new FakeClock(125_000);
    const world = createHttpWorld({ clock });
    for (let i = 0; i <= RATE_LIMITS.standard.limit; i += 1) {
      await handlers.listOffices(call("/api/offices"), world.deps);
    }
    clock.advance(55_000);
    expect((await handlers.listOffices(call("/api/offices"), world.deps)).status).toBe(200);
  });

  it("dispatch et reconcile ont leur propre budget, plus large : l'usage normal n'est pas gêné", async () => {
    const world = createHttpWorld({ clock: new FakeClock(125_000) });
    // Le budget standard est épuisé…
    for (let i = 0; i <= RATE_LIMITS.standard.limit; i += 1) {
      await handlers.listOffices(call("/api/offices"), world.deps);
    }
    expect((await handlers.listOffices(call("/api/offices"), world.deps)).status).toBe(429);
    // … mais la répartition et la réconciliation passent, bien au-delà de 120 appels par minute.
    for (let i = 0; i < RATE_LIMITS.standard.limit + 30; i += 1) {
      const dispatch = await handlers.dispatchTasks(
        call("/api/tasks/dispatch", "POST", { capacity: 1 }),
        world.deps,
      );
      expect(dispatch.status, `dispatch ${i}`).toBe(200);
      const reconcile = await handlers.reconcileTasks(
        call("/api/tasks/reconcile", "POST", { alive: [] }),
        world.deps,
      );
      expect(reconcile.status, `reconcile ${i}`).toBe(200);
    }
  });

  it("dispatch et reconcile sont tout de même plafonnés (budget large, pas infini)", async () => {
    const world = createHttpWorld({ clock: new FakeClock(125_000) });
    let last = 200;
    for (let i = 0; i <= RATE_LIMITS.polling.limit && last === 200; i += 1) {
      last = (
        await handlers.dispatchTasks(
          call("/api/tasks/dispatch", "POST", { capacity: 1 }),
          world.deps,
        )
      ).status;
    }
    expect(last).toBe(429);
  });

  it("les créations sont limitées plus strictement que les lectures", async () => {
    const world = createHttpWorld({ clock: new FakeClock(125_000) });
    const { limit } = RATE_LIMITS.creation;
    for (let i = 0; i < limit; i += 1) {
      const created = await handlers.createCustomProfile(
        call("/api/catalogue", "POST", profile(`Profil ${i}`)),
        world.deps,
      );
      expect(created.status, `création ${i}`).toBe(201);
    }
    const refused = await handlers.createCustomProfile(
      call("/api/catalogue", "POST", profile("De trop")),
      world.deps,
    );
    expect(refused.status).toBe(429);
    expect(refused.headers.get("retry-after")).toBe("55");
    // Les lectures ne sont pas touchées par le budget des créations.
    expect((await handlers.listCatalogue(call("/api/catalogue"), world.deps)).status).toBe(200);
  });
});

describe("créer ou dupliquer un workflow consomme le budget des créations", () => {
  const workflowBody = {
    name: "W",
    description: "",
    startStepId: "a",
    maxLoops: 3,
    steps: [
      {
        id: "a",
        type: "work",
        title: "Écrire",
        instructions: "Écris.",
        agentId: "10000000-0000-4000-8000-000000000101",
        next: { kind: "end" },
      },
    ],
  };

  it("la clé du compteur est « creation » pour la création et la duplication, « standard » pour le reste", async () => {
    const hits: string[] = [];
    const limiter: RateLimiter = {
      hit: async (key) => {
        hits.push(key);
        return { allowed: true, remaining: 1 };
      },
    };
    const world = createHttpWorld({ rateLimiter: limiter });
    world.currentUser.signIn("user-x");
    await handlers.createWorkflow(call("/api/workflows", "POST", workflowBody), world.deps);
    await handlers.duplicateWorkflow(
      call("/api/workflows/dev-reviewed/duplicate", "POST", {}),
      world.deps,
      { workflowId: "dev-reviewed" },
    );
    await handlers.listWorkflows(call("/api/workflows"), world.deps);
    await handlers.updateWorkflow(call("/api/workflows/x", "PATCH", { name: "X" }), world.deps, {
      workflowId: "dev-reviewed",
    });
    await handlers.deleteWorkflow(call("/api/workflows/x", "DELETE"), world.deps, {
      workflowId: "dev-reviewed",
    });
    expect(hits).toEqual([
      "creation:user-x",
      "creation:user-x",
      "standard:user-x",
      "standard:user-x",
      "standard:user-x",
    ]);
  });

  it("429 au-delà de la limite des créations, lectures épargnées", async () => {
    const world = createHttpWorld({ clock: new FakeClock(125_000) });
    for (let i = 0; i < RATE_LIMITS.creation.limit; i += 1) {
      const response = await handlers.duplicateWorkflow(
        call("/api/workflows/dev-reviewed/duplicate", "POST", {}),
        world.deps,
        { workflowId: "dev-reviewed" },
      );
      expect(response.status, `duplication ${i}`).toBe(201);
    }
    const refused = await handlers.createWorkflow(
      call("/api/workflows", "POST", workflowBody),
      world.deps,
    );
    expect(refused.status).toBe(429);
    expect((await handlers.listWorkflows(call("/api/workflows"), world.deps)).status).toBe(200);
  });
});

describe("ce qui ne consomme pas de budget", () => {
  it("une requête sans session répond 401 sans toucher au limiteur", async () => {
    const hits: string[] = [];
    const limiter: RateLimiter = {
      hit: async (key) => {
        hits.push(key);
        return { allowed: true, remaining: 1 };
      },
    };
    const world = createHttpWorld({ rateLimiter: limiter });
    world.currentUser.signOut();
    expect((await handlers.listOffices(call("/api/offices"), world.deps)).status).toBe(401);
    expect(hits).toEqual([]);
  });

  it("une requête refusée par la garde (hôte) ne consomme rien non plus", async () => {
    const hits: string[] = [];
    const limiter: RateLimiter = {
      hit: async (key) => {
        hits.push(key);
        return { allowed: true, remaining: 1 };
      },
    };
    const world = createHttpWorld({ rateLimiter: limiter });
    const response = await handlers.listOffices(
      call("/api/offices", "GET", undefined, { host: "evil.example" }),
      world.deps,
    );
    expect(response.status).toBe(403);
    expect(hits).toEqual([]);
  });

  it("la clé du compteur nomme la classe et l'utilisateur", async () => {
    const hits: string[] = [];
    const limiter: RateLimiter = {
      hit: async (key) => {
        hits.push(key);
        return { allowed: true, remaining: 1 };
      },
    };
    const world = createHttpWorld({ rateLimiter: limiter });
    world.currentUser.signIn("user-x");
    await handlers.listOffices(call("/api/offices"), world.deps);
    await handlers.dispatchTasks(call("/api/tasks/dispatch", "POST", { capacity: 1 }), world.deps);
    await handlers.createCustomProfile(call("/api/catalogue", "POST", profile("P")), world.deps);
    expect(hits).toEqual(["standard:user-x", "polling:user-x", "creation:user-x"]);
  });

  it("une panne du limiteur répond 500 générique (fermé par défaut), sans détail", async () => {
    const limiter: RateLimiter = {
      hit: async () => {
        throw new Error("connexion postgres://secret@db perdue");
      },
    };
    const world = createHttpWorld({ rateLimiter: limiter });
    const response = await handlers.listOffices(call("/api/offices"), world.deps);
    expect(response.status).toBe(500);
    expect(JSON.stringify(await json(response))).not.toContain("postgres://");
  });
});
