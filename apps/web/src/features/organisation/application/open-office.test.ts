import { describe, expect, it } from "vitest";
import { recordLocks } from "../../../testing/lock-recorder";
import { createOrganisationWorld } from "../../../testing/organisation-world";
import { officeFixture } from "../../../testing/organisation-fixtures";
import { OpenOffice } from "./open-office";
import { SlotTakenError, type OrganisationUnitOfWork } from "./ports";

const input = { name: "Siège", workingDirectory: "./siege/", seats: 4 };

describe("OpenOffice", () => {
  it("crée le bureau et journalise office.opened dans la même unité de travail", async () => {
    const world = createOrganisationWorld();
    const result = await new OpenOffice(...world.deps).execute(input);
    expect(result).toMatchObject({
      ok: true,
      value: { id: "id-1", name: "Siège", workingDirectory: "siege", seats: 4, createdAt: 1000 },
    });
    const snapshot = world.uow.snapshot();
    expect(snapshot.offices).toHaveLength(1);
    expect(snapshot.activity).toMatchObject([
      { id: "id-2", kind: "office.opened", officeId: "id-1", at: 1000 },
    ]);
  });

  it("refuse une entrée invalide sans rien écrire", async () => {
    const world = createOrganisationWorld();
    const result = await new OpenOffice(...world.deps).execute({ ...input, seats: 2 });
    expect(result).toMatchObject({ ok: false, error: { code: "invalid", field: "seats" } });
    expect(world.uow.snapshot()).toEqual({
      offices: [],
      agents: [],
      customProfiles: [],
      workflows: [],
      workflowRuns: [],
      routines: [],
      routineSkips: [],
      agentGroups: [],
      conversations: [],
      conversationMessages: [],
      tools: [],
      tasks: [],
      activity: [],
      deliverables: [],
    });
  });

  describe("emplacement et ambiance", () => {
    it("le tout premier bureau va à l'origine, ambiance par défaut", async () => {
      const world = createOrganisationWorld();
      const result = await new OpenOffice(...world.deps).execute(input);
      expect(result).toMatchObject({
        ok: true,
        value: { slot: { x: 0, y: 0 }, ambiance: "light_wood" },
      });
    });

    it("sans emplacement demandé, prend le premier emplacement libre voisin (étage compact)", async () => {
      const world = createOrganisationWorld();
      const open = new OpenOffice(...world.deps);
      await open.execute(input);
      const second = await open.execute(input);
      const third = await open.execute(input);
      expect(second).toMatchObject({ ok: true, value: { slot: { x: 0, y: -1 } } });
      expect(third).toMatchObject({ ok: true, value: { slot: { x: -1, y: 0 } } });
    });

    it("ouvrir, fermer, rouvrir : l'emplacement libéré est réutilisé", async () => {
      const world = createOrganisationWorld();
      const open = new OpenOffice(...world.deps);
      await open.execute(input);
      const second = await open.execute(input);
      if (!second.ok) throw new Error("bureau attendu");
      await world.uow.run((tx) => tx.offices.delete(second.value.id));
      const reopened = await open.execute(input);
      expect(reopened).toMatchObject({ ok: true, value: { slot: { x: 0, y: -1 } } });
      const asked = await open.execute({ ...input, slot: { x: 1, y: 0 } });
      expect(asked).toMatchObject({ ok: true, value: { slot: { x: 1, y: 0 } } });
    });

    it("accepte un emplacement voisin et une ambiance demandés", async () => {
      const world = createOrganisationWorld();
      await world.put({ offices: [officeFixture()] });
      const result = await new OpenOffice(...world.deps).execute({
        ...input,
        slot: { x: 1, y: 0 },
        ambiance: "gaming",
      });
      expect(result).toMatchObject({
        ok: true,
        value: { slot: { x: 1, y: 0 }, ambiance: "gaming" },
      });
      expect(world.uow.snapshot().offices.map((o) => o.slot)).toEqual([
        { x: 0, y: 0 },
        { x: 1, y: 0 },
      ]);
    });

    it("refuse un emplacement pris (slot_taken) sans rien écrire", async () => {
      const world = createOrganisationWorld();
      await world.put({ offices: [officeFixture()] });
      const result = await new OpenOffice(...world.deps).execute({
        ...input,
        slot: { x: 0, y: 0 },
      });
      expect(result).toMatchObject({ ok: false, error: { code: "slot_taken" } });
      expect(world.uow.snapshot().offices).toHaveLength(1);
      expect(world.uow.snapshot().activity).toEqual([]);
    });

    it("refuse un emplacement non voisin (slot_not_adjacent) avec un message clair", async () => {
      const world = createOrganisationWorld();
      await world.put({ offices: [officeFixture()] });
      const result = await new OpenOffice(...world.deps).execute({
        ...input,
        slot: { x: 3, y: 0 },
      });
      expect(result).toMatchObject({ ok: false, error: { code: "slot_not_adjacent" } });
      if (!result.ok) expect(result.error.message).toMatch(/voisin|côté/);
      expect(world.uow.snapshot().offices).toHaveLength(1);
    });

    it("refuse une ambiance inconnue", async () => {
      const world = createOrganisationWorld();
      const result = await new OpenOffice(...world.deps).execute({ ...input, ambiance: "marbre" });
      expect(result).toMatchObject({ ok: false, error: { code: "invalid", field: "ambiance" } });
    });

    it("un brouillon invalide ne prend pas le verrou de création", async () => {
      const world = createOrganisationWorld();
      const locks: string[] = [];
      const open = new OpenOffice(recordLocks(world.uow, locks), world.ids, world.clock);
      const drafts = [
        { ...input, name: "" },
        { ...input, seats: 2 },
        { ...input, ambiance: "marbre" },
        { ...input, slot: { x: 99, y: 0 } },
      ];
      const fields = ["name", "seats", "ambiance", "slot"];
      for (const [index, draft] of drafts.entries()) {
        expect(await open.execute(draft)).toMatchObject({
          ok: false,
          error: { code: "invalid", field: fields[index] },
        });
      }
      expect(locks).toEqual([]);
      await open.execute(input);
      expect(locks).toEqual(["creation"]);
    });

    it("choisit l'emplacement sous le verrou de création, dans la même unité de travail", async () => {
      const world = createOrganisationWorld();
      const calls: string[] = [];
      const uow: OrganisationUnitOfWork = {
        run: (work) =>
          world.uow.run((tx) =>
            work({
              ...tx,
              offices: {
                ...tx.offices,
                lockCreation: async () => {
                  calls.push("lock");
                  await tx.offices.lockCreation();
                },
                list: async () => {
                  calls.push("list");
                  return tx.offices.list();
                },
                save: async (office) => {
                  calls.push("save");
                  await tx.offices.save(office);
                },
              },
            }),
          ),
      };
      await new OpenOffice(uow, world.ids, world.clock).execute(input);
      expect(calls).toEqual(["lock", "list", "save"]);
    });

    it("deux créations simultanées sans emplacement : deux emplacements distincts", async () => {
      const world = createOrganisationWorld();
      const open = new OpenOffice(...world.deps);
      await open.execute(input);
      const results = await Promise.all([open.execute(input), open.execute(input)]);
      expect(results.every((r) => r.ok)).toBe(true);
      const slots = world.uow.snapshot().offices.map((o) => `${o.slot.x},${o.slot.y}`);
      expect(new Set(slots).size).toBe(3);
    });

    it("deux créations simultanées sur le même emplacement : une seule réussit", async () => {
      const world = createOrganisationWorld();
      await world.put({ offices: [officeFixture()] });
      const open = new OpenOffice(...world.deps);
      const request = { ...input, slot: { x: 1, y: 0 } };
      const results = await Promise.all([open.execute(request), open.execute(request)]);
      expect(results.map((r) => (r.ok ? "ok" : r.error.code)).sort()).toEqual(["ok", "slot_taken"]);
      expect(world.uow.snapshot().offices).toHaveLength(2);
    });

    it("traduit une violation d'unicité du dépôt (filet) en slot_taken", async () => {
      const world = createOrganisationWorld();
      await world.put({ offices: [officeFixture()] });
      // Lecture périmée : le contrôle passe, c'est la contrainte du dépôt qui refuse.
      const uow: OrganisationUnitOfWork = {
        run: (work) =>
          world.uow.run((tx) =>
            work({
              ...tx,
              offices: {
                ...tx.offices,
                list: async () => [],
                save: async () => {
                  throw new SlotTakenError();
                },
              },
            }),
          ),
      };
      const result = await new OpenOffice(uow, world.ids, world.clock).execute(input);
      expect(result).toMatchObject({ ok: false, error: { code: "slot_taken" } });
      expect(world.uow.snapshot().activity).toEqual([]);
    });

    it("relaie toute autre erreur du dépôt", async () => {
      const world = createOrganisationWorld();
      const uow: OrganisationUnitOfWork = {
        run: (work) =>
          world.uow.run((tx) =>
            work({
              ...tx,
              offices: {
                ...tx.offices,
                save: async () => {
                  throw new Error("panne");
                },
              },
            }),
          ),
      };
      await expect(new OpenOffice(uow, world.ids, world.clock).execute(input)).rejects.toThrow(
        "panne",
      );
    });
  });
});

describe("OpenOffice : bureau du CEO (#87)", () => {
  it("ouvre un bureau standard voisin du bureau du CEO (l'emplacement du CEO reste réservé)", async () => {
    const world = createOrganisationWorld();
    await world.put({
      offices: [
        officeFixture({
          id: "office-ceo",
          kind: "ceo",
          workingDirectory: "",
          seats: 6,
          slot: { x: 0, y: 0 },
        }),
      ],
    });
    const result = await new OpenOffice(...world.deps).execute({
      name: "Annexe",
      workingDirectory: "annexe",
      seats: 4,
    });
    expect(result).toMatchObject({ ok: true, value: { kind: "standard", slot: { x: 0, y: -1 } } });
    expect(
      await new OpenOffice(...world.deps).execute({
        name: "Autre",
        workingDirectory: "autre",
        seats: 4,
        slot: { x: 0, y: 0 },
      }),
    ).toMatchObject({ ok: false, error: { code: "slot_taken" } });
  });
});
