import { describe, expect, it } from "vitest";
import { officeFixture } from "../../../testing/organisation-fixtures";
import { createOrganisationWorld } from "../../../testing/organisation-world";
import { invalid } from "../domain/errors";
import { ok } from "../domain/result";
import { runAtomically } from "./atomic";

describe("runAtomically", () => {
  it("valide les écritures quand le travail renvoie un succès", async () => {
    const world = createOrganisationWorld();
    const result = await runAtomically(world.uow, async (tx) => {
      await tx.offices.save(officeFixture());
      return ok("fait");
    });
    expect(result).toEqual({ ok: true, value: "fait" });
    expect(world.uow.snapshot().offices).toHaveLength(1);
  });

  it("annule toutes les écritures quand le travail renvoie une erreur, et la renvoie telle quelle", async () => {
    const world = createOrganisationWorld();
    const result = await runAtomically(world.uow, async (tx) => {
      await tx.offices.save(officeFixture());
      return invalid("name", "refusé");
    });
    expect(result).toMatchObject({ ok: false, error: { code: "invalid", field: "name" } });
    expect(world.uow.snapshot().offices).toEqual([]);
  });

  it("laisse remonter une exception (annulation, pas de résultat)", async () => {
    const world = createOrganisationWorld();
    await expect(
      runAtomically(world.uow, async (tx) => {
        await tx.offices.save(officeFixture());
        throw new Error("panne");
      }),
    ).rejects.toThrow("panne");
    expect(world.uow.snapshot().offices).toEqual([]);
  });
});
