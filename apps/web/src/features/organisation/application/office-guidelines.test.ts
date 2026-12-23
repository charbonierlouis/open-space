import { describe, expect, it } from "vitest";
import {
  agentFixture,
  officeFixture,
  taskFixture,
  toolFixture,
} from "../../../testing/organisation-fixtures";
import { recordLocks } from "../../../testing/lock-recorder";
import { createOrganisationWorld } from "../../../testing/organisation-world";
import { MAX_OFFICE_GUIDELINES } from "../domain/office-guideline";
import { AddOfficeGuideline } from "./add-office-guideline";
import { RemoveCompanyTool } from "./remove-company-tool";
import { RemoveOfficeGuideline } from "./remove-office-guideline";
import { ReviseOfficeGuideline } from "./revise-office-guideline";
import { SetOfficeToolAccess } from "./set-office-tool-access";
import { UpdateOffice } from "./update-office";

const existing = [{ id: "g-1", text: "TDD" }];

const setup = async (guidelines = existing) => {
  const world = createOrganisationWorld();
  await world.put({
    offices: [officeFixture({ guidelines })],
    agents: [agentFixture()],
    tasks: [taskFixture({ status: "in_progress", attempt: { id: "a", claimedAt: 1 } })],
  });
  const stored = () => world.uow.snapshot().offices[0]?.guidelines;
  return { world, stored };
};

describe("AddOfficeGuideline", () => {
  const add = (world: ReturnType<typeof createOrganisationWorld>, officeId: string, text: string) =>
    new AddOfficeGuideline(...world.deps).execute(officeId, text);

  it("enregistre la consigne et renvoie le bureau, sans toucher à la tâche en cours", async () => {
    const { world, stored } = await setup();
    const tasks = world.uow.snapshot().tasks;
    const result = await add(world, "office-1", " DDD ");
    expect(result).toMatchObject({ ok: true, value: { id: "office-1", updatedAt: 1_000 } });
    expect(stored()).toEqual([...existing, { id: "id-1", text: "DDD" }]);
    expect(world.uow.snapshot().tasks).toEqual(tasks);
  });

  it("écrit sous le verrou du bureau", async () => {
    const { world } = await setup();
    const locks: string[] = [];
    await new AddOfficeGuideline(recordLocks(world.uow, locks), world.ids, world.clock).execute(
      "office-1",
      "DDD",
    );
    expect(locks).toEqual(["office:office-1"]);
  });

  it("deux ajouts simultanés à 19 consignes : un seul passe", async () => {
    const full = Array.from({ length: MAX_OFFICE_GUIDELINES - 1 }, (_, i) => ({
      id: `g-${i}`,
      text: "Règle",
    }));
    const { world, stored } = await setup(full);
    const results = await Promise.all([add(world, "office-1", "A"), add(world, "office-1", "B")]);
    expect(results.map((result) => (result.ok ? "ok" : result.error.code))).toEqual([
      "ok",
      "guideline_limit_reached",
    ]);
    expect(stored()).toHaveLength(MAX_OFFICE_GUIDELINES);
  });

  it("refuse un bureau inconnu, un texte vide et le bureau du CEO sans rien écrire", async () => {
    const { world, stored } = await setup();
    expect(await add(world, "absent", "DDD")).toMatchObject({
      ok: false,
      error: { code: "not_found" },
    });
    expect(await add(world, "office-1", "  ")).toMatchObject({ error: { code: "invalid" } });
    expect(stored()).toEqual(existing);
    await world.put({ offices: [officeFixture({ kind: "ceo" })] });
    expect(await add(world, "office-1", "DDD")).toMatchObject({
      error: { code: "ceo_office_locked" },
    });
    expect(stored()).toEqual([]);
  });
});

describe("ReviseOfficeGuideline", () => {
  it("remplace le texte sous le verrou du bureau", async () => {
    const { world, stored } = await setup();
    const locks: string[] = [];
    const result = await new ReviseOfficeGuideline(
      recordLocks(world.uow, locks),
      world.clock,
    ).execute("office-1", "g-1", "Tests d'abord");
    expect(result.ok).toBe(true);
    expect(locks).toEqual(["office:office-1"]);
    expect(stored()).toEqual([{ id: "g-1", text: "Tests d'abord" }]);
  });

  it("refuse un bureau ou une consigne inconnus", async () => {
    const { world, stored } = await setup();
    const revise = new ReviseOfficeGuideline(world.uow, world.clock);
    expect(await revise.execute("absent", "g-1", "X")).toMatchObject({
      error: { code: "not_found", message: "Bureau introuvable." },
    });
    expect(await revise.execute("office-1", "absente", "X")).toMatchObject({
      error: { code: "not_found", message: "Consigne introuvable." },
    });
    expect(stored()).toEqual(existing);
  });
});

describe("RemoveOfficeGuideline", () => {
  it("retire la consigne sous le verrou du bureau", async () => {
    const { world, stored } = await setup();
    const locks: string[] = [];
    const result = await new RemoveOfficeGuideline(
      recordLocks(world.uow, locks),
      world.clock,
    ).execute("office-1", "g-1");
    expect(result.ok).toBe(true);
    expect(locks).toEqual(["office:office-1"]);
    expect(stored()).toEqual([]);
  });

  it("refuse un bureau ou une consigne inconnus", async () => {
    const { world } = await setup();
    const remove = new RemoveOfficeGuideline(world.uow, world.clock);
    expect(await remove.execute("absent", "g-1")).toMatchObject({ error: { code: "not_found" } });
    expect(await remove.execute("office-1", "absente")).toMatchObject({
      error: { code: "not_found" },
    });
  });
});

describe("les autres écritures de bureau conservent les consignes (#445)", () => {
  it("renommer, changer d'ambiance, choisir les outils, retirer un outil", async () => {
    const { world, stored } = await setup();
    await world.put({ tools: [toolFixture({ id: "docs" })] });
    const updated = await new UpdateOffice(...world.deps).execute("office-1", {
      name: "Data",
      ambiance: "gaming",
    });
    expect(updated.ok).toBe(true);
    expect(stored()).toEqual(existing);
    const tools = await new SetOfficeToolAccess(world.uow, world.clock).execute("office-1", {
      mode: "explicit",
      toolIds: ["docs"],
    });
    expect(tools.ok).toBe(true);
    expect(stored()).toEqual(existing);
    expect((await new RemoveCompanyTool(world.uow, world.clock).execute("docs")).ok).toBe(true);
    expect(stored()).toEqual(existing);
  });
});
