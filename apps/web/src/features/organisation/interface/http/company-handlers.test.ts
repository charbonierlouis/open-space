import { describe, expect, it } from "vitest";
import type { Id } from "@open-space/shared/domain";
import { createHttpWorld } from "./testing/http-world";
import { createLegacyCompany } from "../../domain/company";
import * as handlers from "./handlers";

const call = (method: string, body?: unknown, headers: Record<string, string> = {}) =>
  new Request("http://localhost:3000/api/company", {
    method,
    headers: {
      host: "localhost:3000",
      ...(body === undefined ? {} : { "content-type": "application/json" }),
      ...headers,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const json = async (response: Response) => (await response.json()) as Record<string, any>;

describe("GET /api/company", () => {
  it("sans session : 401 et corps d'erreur cohérent, rien n'est créé", async () => {
    const world = createHttpWorld();
    world.currentUser.signOut();
    const response = await handlers.getCompany(call("GET"), world.deps);
    expect(response.status).toBe(401);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await json(response)).toEqual({
      error: { code: "unauthenticated", message: expect.any(String) },
    });
    expect(world.companies.snapshot()).toEqual([]);
  });

  it("à la première connexion : crée une entreprise vide (outcome created)", async () => {
    const world = createHttpWorld();
    world.currentUser.signIn("user-a");
    const response = await handlers.getCompany(call("GET"), world.deps);
    expect(response.status).toBe(200);
    expect(await json(response)).toEqual({
      company: {
        id: expect.any(String),
        name: "Mon entreprise",
        claimedLegacy: false,
        ceoAutoAssign: false,
        maxConcurrentAgents: 3,
        createdAt: expect.any(Number),
        updatedAt: expect.any(Number),
      },
      outcome: "created",
      claimedLegacy: false,
    });
  });

  it("le CEO fondé avec l'entreprise est visible des handlers (même stockage que le monde HTTP)", async () => {
    const world = createHttpWorld();
    world.currentUser.signIn("user-a");
    await handlers.getCompany(call("GET"), world.deps);
    const response = await handlers.listOffices(
      new Request("http://localhost:3000/api/offices", { headers: { host: "localhost:3000" } }),
      world.deps,
    );
    const offices = (await json(response)).offices as { kind: string }[];
    expect(offices.map((office) => office.kind)).toEqual(["ceo"]);
  });

  it("n'expose ni le propriétaire ni l'identifiant Clerk", async () => {
    const world = createHttpWorld();
    world.currentUser.signIn("user-secret-id");
    const text = JSON.stringify(await json(await handlers.getCompany(call("GET"), world.deps)));
    expect(text).not.toContain("user-secret-id");
    expect(text).not.toContain("ownerUserId");
  });

  it("à la reconnexion : retrouve la même entreprise (outcome existing)", async () => {
    const world = createHttpWorld();
    world.currentUser.signIn("user-a");
    const first = await json(await handlers.getCompany(call("GET"), world.deps));
    const again = await json(await handlers.getCompany(call("GET"), world.deps));
    expect(again.outcome).toBe("existing");
    expect(again.company.id).toBe(first.company.id);
  });

  it("le premier compte reçoit l'entreprise héritée et l'UI peut l'annoncer (claimedLegacy)", async () => {
    const world = createHttpWorld();
    world.companies.put(createLegacyCompany({ id: "legacy", now: 1 }));
    world.currentUser.signIn("user-a");
    const first = await json(await handlers.getCompany(call("GET"), world.deps));
    expect(first).toMatchObject({
      company: { id: "legacy", claimedLegacy: true },
      outcome: "claimed_legacy",
      claimedLegacy: true,
    });
    // L'indicateur propre à la requête retombe ; celui de l'entreprise reste.
    const again = await json(await handlers.getCompany(call("GET"), world.deps));
    expect(again).toMatchObject({
      company: { id: "legacy", claimedLegacy: true },
      outcome: "existing",
      claimedLegacy: false,
    });
    world.currentUser.signIn("user-b");
    const second = await json(await handlers.getCompany(call("GET"), world.deps));
    expect(second).toMatchObject({ outcome: "created", company: { claimedLegacy: false } });
    expect(second.company.id).not.toBe("legacy");
  });

  it("passe par la garde d'accès (hôte non local : 403 avant toute lecture)", async () => {
    const world = createHttpWorld();
    const response = await handlers.getCompany(
      call("GET", undefined, { host: "evil.example" }),
      world.deps,
    );
    expect(response.status).toBe(403);
    expect(world.companies.snapshot()).toEqual([]);
  });
});

describe("PATCH /api/company", () => {
  it("renomme l'entreprise courante (même à la première connexion)", async () => {
    const world = createHttpWorld();
    world.currentUser.signIn("user-a");
    const response = await handlers.updateCompany(call("PATCH", { name: "  Acme " }), world.deps);
    expect(response.status).toBe(200);
    expect((await json(response)).company).toMatchObject({ name: "Acme" });
    const read = await json(await handlers.getCompany(call("GET"), world.deps));
    expect(read.company.name).toBe("Acme");
    expect(read.outcome).toBe("existing");
  });

  it("« Laisser le CEO confier directement » : désactivé par défaut, modifiable, relu ensuite (#88)", async () => {
    const world = createHttpWorld();
    world.currentUser.signIn("user-a");
    const first = await json(await handlers.getCompany(call("GET"), world.deps));
    expect(first.company.ceoAutoAssign).toBe(false);
    const enabled = await handlers.updateCompany(
      call("PATCH", { ceoAutoAssign: true }),
      world.deps,
    );
    expect(enabled.status).toBe(200);
    expect((await json(enabled)).company).toMatchObject({
      ceoAutoAssign: true,
      name: "Mon entreprise",
    });
    const read = await json(await handlers.getCompany(call("GET"), world.deps));
    expect(read.company.ceoAutoAssign).toBe(true);
    const both = await handlers.updateCompany(
      call("PATCH", { name: "Acme", ceoAutoAssign: false }),
      world.deps,
    );
    expect((await json(both)).company).toMatchObject({ name: "Acme", ceoAutoAssign: false });
  });

  it("le réglage d'un utilisateur n'affecte jamais l'entreprise d'un autre", async () => {
    const world = createHttpWorld();
    world.currentUser.signIn("user-a");
    await handlers.updateCompany(call("PATCH", { ceoAutoAssign: true }), world.deps);
    world.currentUser.signIn("user-b");
    const b = await json(await handlers.getCompany(call("GET"), world.deps));
    expect(b.company.ceoAutoAssign).toBe(false);
  });

  it("nombre maximal d'agents : modifiable, relu ensuite, propre à chaque entreprise (#409)", async () => {
    const world = createHttpWorld();
    world.currentUser.signIn("user-a");
    const updated = await handlers.updateCompany(
      call("PATCH", { maxConcurrentAgents: 7 }),
      world.deps,
    );
    expect(updated.status).toBe(200);
    expect((await json(updated)).company.maxConcurrentAgents).toBe(7);
    const read = await json(await handlers.getCompany(call("GET"), world.deps));
    expect(read.company.maxConcurrentAgents).toBe(7);
    world.currentUser.signIn("user-b");
    const other = await json(await handlers.getCompany(call("GET"), world.deps));
    expect(other.company.maxConcurrentAgents).toBe(3);
  });

  it.each([
    [0, 422],
    [11, 422],
    [2.5, 422],
    ["5", 400],
    ["", 400],
    [null, 400],
  ])(
    "nombre maximal d'agents %j : refusé (%i), l'ancienne valeur reste (#409)",
    async (value, status) => {
      const world = createHttpWorld();
      await handlers.updateCompany(call("PATCH", { maxConcurrentAgents: 7 }), world.deps);
      const refused = await handlers.updateCompany(
        call("PATCH", { maxConcurrentAgents: value }),
        world.deps,
      );
      expect(refused.status).toBe(status);
      const read = await json(await handlers.getCompany(call("GET"), world.deps));
      expect(read.company.maxConcurrentAgents).toBe(7);
    },
  );

  it("sans session : 401", async () => {
    const world = createHttpWorld();
    world.currentUser.signOut();
    const response = await handlers.updateCompany(call("PATCH", { name: "X" }), world.deps);
    expect(response.status).toBe(401);
  });

  it("nom invalide : 422 avec le champ ; forme invalide : 400", async () => {
    const world = createHttpWorld();
    const tooShort = await handlers.updateCompany(call("PATCH", { name: "  " }), world.deps);
    expect(tooShort.status).toBe(422);
    expect((await json(tooShort)).error).toMatchObject({ code: "invalid", field: "name" });
    for (const body of [
      {},
      { name: 3 },
      { ceoAutoAssign: "oui" },
      { ceoAutoAssign: 1 },
      { name: "X", ownerUserId: "user-b" },
    ]) {
      const response = await handlers.updateCompany(call("PATCH", body), world.deps);
      expect(response.status, JSON.stringify(body)).toBe(400);
    }
  });

  it("ne peut jamais viser l'entreprise d'un autre : chacun ne renomme que la sienne", async () => {
    const world = createHttpWorld();
    world.currentUser.signIn("user-a");
    await handlers.updateCompany(call("PATCH", { name: "Entreprise A" }), world.deps);
    world.currentUser.signIn("user-b");
    await handlers.updateCompany(call("PATCH", { name: "Entreprise B" }), world.deps);
    world.currentUser.signIn("user-a");
    const a = await json(await handlers.getCompany(call("GET"), world.deps));
    world.currentUser.signIn("user-b");
    const b = await json(await handlers.getCompany(call("GET"), world.deps));
    expect([a.company.name, b.company.name]).toEqual(["Entreprise A", "Entreprise B"]);
    expect(a.company.id).not.toBe(b.company.id as Id);
  });
});
