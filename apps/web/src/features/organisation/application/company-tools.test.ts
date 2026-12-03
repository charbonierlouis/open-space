import { describe, expect, it } from "vitest";
import { agentFixture, officeFixture, toolFixture } from "../../../testing/organisation-fixtures";
import { recordLocks } from "../../../testing/lock-recorder";
import { createOrganisationWorld } from "../../../testing/organisation-world";
import type { ToolAccess } from "../domain/tool-access";
import type { OrganisationUnitOfWork } from "./ports";
import { AddCompanyTool } from "./add-company-tool";
import { GetEffectiveTools } from "./get-effective-tools";
import { ListCompanyTools } from "./list-company-tools";
import { RemoveCompanyTool } from "./remove-company-tool";
import { SetAgentToolAccess } from "./set-agent-tool-access";
import { SetOfficeToolAccess } from "./set-office-tool-access";

const A = toolFixture({ id: "a", name: "A" });
const B = toolFixture({ id: "b", name: "B" });
const C = toolFixture({ id: "c", name: "C" });
const explicit = (...toolIds: string[]): ToolAccess => ({ mode: "explicit", toolIds });
const ids = (tools: readonly { id: string }[]) => tools.map((tool) => tool.id);

const second = () => officeFixture({ id: "office-2", slot: { x: 1, y: 0 } });

describe("ListCompanyTools", () => {
  it("liste les outils de l'entreprise par identifiant", async () => {
    const world = createOrganisationWorld();
    await world.put({ tools: [B, A] });
    const result = await new ListCompanyTools(world.uow).execute();
    expect(result).toMatchObject({ ok: true });
    expect(result.ok && ids(result.value)).toEqual(["a", "b"]);
  });
});

describe("AddCompanyTool", () => {
  it("ajoute un outil sous le verrou des outils", async () => {
    const world = createOrganisationWorld();
    const locks: string[] = [];
    const result = await new AddCompanyTool(recordLocks(world.uow, locks)).execute({
      kind: "connector",
      name: "Documentation",
      transport: "http",
      url: "https://docs.example.com/mcp",
    });
    expect(result).toMatchObject({ ok: true, value: { id: "documentation" } });
    expect(world.uow.snapshot().tools).toEqual([
      expect.objectContaining({ id: "documentation", kind: "connector" }),
    ]);
    expect(locks).toEqual(["tools"]);
  });

  it("refuse un identifiant déjà pris (conflit) sans rien écrire de plus", async () => {
    const world = createOrganisationWorld();
    await world.put({ tools: [A] });
    const result = await new AddCompanyTool(world.uow).execute({
      kind: "connector",
      name: "Autre",
      id: "a",
      transport: "http",
      url: "https://x.example.com",
    });
    expect(result).toMatchObject({ ok: false, error: { code: "tool_exists" } });
    expect(world.uow.snapshot().tools).toEqual([A]);
  });

  it("refuse une saisie invalide (secret dans l'URL)", async () => {
    const world = createOrganisationWorld();
    const result = await new AddCompanyTool(world.uow).execute({
      kind: "connector",
      name: "Docs",
      transport: "http",
      url: "https://user:pass@docs.example.com",
    });
    expect(result).toMatchObject({ ok: false, error: { code: "invalid", field: "url" } });
    expect(world.uow.snapshot().tools).toEqual([]);
  });
});

describe("RemoveCompanyTool : retrait en cascade", () => {
  it("supprime l'outil de l'entreprise", async () => {
    const world = createOrganisationWorld();
    await world.put({ tools: [A, B] });
    const result = await new RemoveCompanyTool(world.uow, world.clock).execute("a");
    expect(result).toEqual({ ok: true, value: undefined });
    expect(ids(world.uow.snapshot().tools)).toEqual(["b"]);
  });

  it("refuse un outil inconnu (404), sans rien changer", async () => {
    const world = createOrganisationWorld();
    await world.put({ tools: [A] });
    const result = await new RemoveCompanyTool(world.uow, world.clock).execute("z");
    expect(result).toMatchObject({ ok: false, error: { code: "not_found" } });
    expect(ids(world.uow.snapshot().tools)).toEqual(["a"]);
  });

  it("le retire des sélections explicites des bureaux et des agents, pas des accès inherit", async () => {
    const world = createOrganisationWorld();
    await world.put({
      tools: [A, B, C],
      offices: [officeFixture({ toolAccess: explicit("a", "b") }), second()],
      agents: [
        agentFixture({ id: "agent-1", toolAccess: explicit("a") }),
        agentFixture({ id: "agent-2", toolAccess: explicit("b", "a") }),
        agentFixture({ id: "agent-3", officeId: "office-2" }),
        agentFixture({ id: "agent-4", officeId: null, toolAccess: explicit("c") }),
      ],
    });
    world.clock.advance(500);
    await new RemoveCompanyTool(world.uow, world.clock).execute("a");
    const { offices, agents } = world.uow.snapshot();
    expect(offices.find((o) => o.id === "office-1")?.toolAccess).toEqual(explicit("b"));
    expect(offices.find((o) => o.id === "office-2")?.toolAccess).toEqual({ mode: "inherit" });
    const access = (id: string) => agents.find((a) => a.id === id)?.toolAccess;
    expect(access("agent-1")).toEqual(explicit());
    expect(access("agent-2")).toEqual(explicit("b"));
    expect(access("agent-3")).toEqual({ mode: "inherit" });
    expect(access("agent-4")).toEqual(explicit("c"));
  });

  it("n'horodate que les lignes modifiées", async () => {
    const world = createOrganisationWorld();
    await world.put({
      tools: [A, B],
      offices: [officeFixture({ toolAccess: explicit("a") }), second()],
      agents: [agentFixture({ toolAccess: explicit("b") })],
    });
    world.clock.advance(500);
    await new RemoveCompanyTool(world.uow, world.clock).execute("a");
    const { offices, agents } = world.uow.snapshot();
    expect(offices.find((o) => o.id === "office-1")?.updatedAt).toBe(1500);
    expect(offices.find((o) => o.id === "office-2")?.updatedAt).toBe(1);
    expect(agents[0]?.updatedAt).toBe(1);
  });

  it("tout dans la même transaction : un échec n'enlève rien", async () => {
    const world = createOrganisationWorld();
    await world.put({
      tools: [A],
      offices: [officeFixture({ toolAccess: explicit("a") })],
    });
    const failing: OrganisationUnitOfWork = {
      run: (work) =>
        world.uow.run((tx) =>
          work({
            ...tx,
            agents: {
              ...tx.agents,
              list: async () => {
                throw new Error("panne");
              },
            },
          }),
        ),
    };
    await expect(new RemoveCompanyTool(failing, world.clock).execute("a")).rejects.toThrow("panne");
    expect(ids(world.uow.snapshot().tools)).toEqual(["a"]);
    expect(world.uow.snapshot().offices[0]?.toolAccess).toEqual(explicit("a"));
  });

  it("pose le verrou des outils avant ceux des lignes", async () => {
    const world = createOrganisationWorld();
    await world.put({
      tools: [A],
      offices: [officeFixture({ toolAccess: explicit("a") })],
      agents: [agentFixture({ toolAccess: explicit("a") })],
    });
    const locks: string[] = [];
    await new RemoveCompanyTool(recordLocks(world.uow, locks), world.clock).execute("a");
    expect(locks).toEqual(["tools", "office:office-1", "agent:agent-1"]);
  });
});

describe("SetOfficeToolAccess", () => {
  it("définit la sélection d'un bureau parmi les outils de l'entreprise", async () => {
    const world = createOrganisationWorld();
    await world.put({ tools: [A, B], offices: [officeFixture()] });
    const result = await new SetOfficeToolAccess(world.uow, world.clock).execute("office-1", {
      mode: "explicit",
      toolIds: ["a"],
    });
    expect(result).toMatchObject({ ok: true, value: { toolAccess: explicit("a") } });
    expect(world.uow.snapshot().offices[0]?.toolAccess).toEqual(explicit("a"));
  });

  it("refuse explicitement une sélection hors de l'entreprise, sans écrire", async () => {
    const world = createOrganisationWorld();
    await world.put({ tools: [A], offices: [officeFixture()] });
    const result = await new SetOfficeToolAccess(world.uow, world.clock).execute("office-1", {
      mode: "explicit",
      toolIds: ["a", "z"],
    });
    expect(result).toMatchObject({ ok: false, error: { code: "invalid", field: "toolIds" } });
    expect(world.uow.snapshot().offices[0]?.toolAccess).toEqual({ mode: "inherit" });
  });

  it("refuse un accès mal formé", async () => {
    const world = createOrganisationWorld();
    await world.put({ tools: [A], offices: [officeFixture()] });
    const result = await new SetOfficeToolAccess(world.uow, world.clock).execute("office-1", {
      mode: "explicit",
    });
    expect(result).toMatchObject({ ok: false, error: { code: "invalid" } });
  });

  it("bureau inconnu : 404 ; bureau du CEO : verrouillé", async () => {
    const world = createOrganisationWorld();
    await world.put({ offices: [officeFixture({ id: "ceo-office", kind: "ceo" })] });
    const set = new SetOfficeToolAccess(world.uow, world.clock);
    expect(await set.execute("inconnu", { mode: "inherit" })).toMatchObject({
      ok: false,
      error: { code: "not_found" },
    });
    expect(await set.execute("ceo-office", { mode: "inherit" })).toMatchObject({
      ok: false,
      error: { code: "ceo_office_locked" },
    });
  });

  it("restreindre le bureau retire l'outil des agents explicites de CE bureau, seulement", async () => {
    const world = createOrganisationWorld();
    await world.put({
      tools: [A, B, C],
      offices: [officeFixture(), second()],
      agents: [
        agentFixture({ id: "agent-1", toolAccess: explicit("a", "b") }),
        agentFixture({ id: "agent-2", toolAccess: explicit("c") }),
        agentFixture({ id: "agent-3" }),
        agentFixture({ id: "agent-4", officeId: "office-2", toolAccess: explicit("a", "b") }),
      ],
    });
    await new SetOfficeToolAccess(world.uow, world.clock).execute("office-1", {
      mode: "explicit",
      toolIds: ["a", "c"],
    });
    const access = (id: string) =>
      world.uow.snapshot().agents.find((agent) => agent.id === id)?.toolAccess;
    expect(access("agent-1")).toEqual(explicit("a"));
    expect(access("agent-2")).toEqual(explicit("c"));
    expect(access("agent-3")).toEqual({ mode: "inherit" });
    expect(access("agent-4")).toEqual(explicit("a", "b"));
  });

  it("élargir le bureau ou repasser en inherit ne touche pas les agents", async () => {
    const world = createOrganisationWorld();
    await world.put({
      tools: [A, B],
      offices: [officeFixture({ toolAccess: explicit("a") })],
      agents: [agentFixture({ toolAccess: explicit("a") })],
    });
    const set = new SetOfficeToolAccess(world.uow, world.clock);
    await set.execute("office-1", { mode: "explicit", toolIds: ["a", "b"] });
    await set.execute("office-1", { mode: "inherit" });
    expect(world.uow.snapshot().agents[0]?.toolAccess).toEqual(explicit("a"));
  });

  it("ignore un agent parti du bureau entre la lecture et son verrou", async () => {
    const world = createOrganisationWorld();
    await world.put({
      tools: [A, B],
      offices: [officeFixture(), second()],
      agents: [agentFixture({ toolAccess: explicit("a", "b") })],
    });
    // Le déplacement s'intercale : la liste initiale voit l'agent dans office-1, le verrou le voit dans office-2.
    const racing: OrganisationUnitOfWork = {
      run: (work) =>
        world.uow.run((tx) =>
          work({
            ...tx,
            agents: {
              ...tx.agents,
              getForUpdate: async (id) => {
                const agent = await tx.agents.getForUpdate(id);
                return agent && { ...agent, officeId: "office-2" };
              },
            },
          }),
        ),
    };
    await new SetOfficeToolAccess(racing, world.clock).execute("office-1", {
      mode: "explicit",
      toolIds: ["a"],
    });
    expect(world.uow.snapshot().agents[0]?.toolAccess).toEqual(explicit("a", "b"));
  });

  it("pose les verrous dans l'ordre : outils, bureau, agents touchés", async () => {
    const world = createOrganisationWorld();
    await world.put({
      tools: [A, B],
      offices: [officeFixture()],
      agents: [agentFixture({ toolAccess: explicit("a", "b") })],
    });
    const locks: string[] = [];
    await new SetOfficeToolAccess(recordLocks(world.uow, locks), world.clock).execute("office-1", {
      mode: "explicit",
      toolIds: ["a"],
    });
    expect(locks).toEqual(["tools", "office:office-1", "agent:agent-1"]);
  });
});

describe("SetAgentToolAccess", () => {
  it("définit la sélection d'un agent dans celle de son bureau", async () => {
    const world = createOrganisationWorld();
    await world.put({
      tools: [A, B, C],
      offices: [officeFixture({ toolAccess: explicit("a", "b") })],
      agents: [agentFixture()],
    });
    const result = await new SetAgentToolAccess(world.uow, world.clock).execute("agent-1", {
      mode: "explicit",
      toolIds: ["b"],
    });
    expect(result).toMatchObject({ ok: true, value: { toolAccess: explicit("b") } });
  });

  it("refuse explicitement une sélection qui n'est pas incluse dans celle du bureau", async () => {
    const world = createOrganisationWorld();
    await world.put({
      tools: [A, B, C],
      offices: [officeFixture({ toolAccess: explicit("a") })],
      agents: [agentFixture()],
    });
    const result = await new SetAgentToolAccess(world.uow, world.clock).execute("agent-1", {
      mode: "explicit",
      toolIds: ["a", "c"],
    });
    expect(result).toMatchObject({ ok: false, error: { code: "invalid", field: "toolIds" } });
    expect(world.uow.snapshot().agents[0]?.toolAccess).toEqual({ mode: "inherit" });
  });

  it("bureau en inherit : toute l'entreprise est permise, rien d'autre", async () => {
    const world = createOrganisationWorld();
    await world.put({ tools: [A, B], offices: [officeFixture()], agents: [agentFixture()] });
    const set = new SetAgentToolAccess(world.uow, world.clock);
    expect(await set.execute("agent-1", { mode: "explicit", toolIds: ["a", "b"] })).toMatchObject({
      ok: true,
    });
    expect(await set.execute("agent-1", { mode: "explicit", toolIds: ["z"] })).toMatchObject({
      ok: false,
      error: { code: "invalid" },
    });
  });

  it("agent sans bureau : inclus dans l'entreprise", async () => {
    const world = createOrganisationWorld();
    await world.put({ tools: [A], agents: [agentFixture({ officeId: null })] });
    const set = new SetAgentToolAccess(world.uow, world.clock);
    expect(await set.execute("agent-1", { mode: "explicit", toolIds: ["a"] })).toMatchObject({
      ok: true,
    });
    expect(await set.execute("agent-1", { mode: "explicit", toolIds: ["b"] })).toMatchObject({
      ok: false,
    });
  });

  it("repasser en inherit est toujours permis", async () => {
    const world = createOrganisationWorld();
    await world.put({
      tools: [A],
      offices: [officeFixture({ toolAccess: explicit() })],
      agents: [agentFixture({ toolAccess: explicit() })],
    });
    expect(
      await new SetAgentToolAccess(world.uow, world.clock).execute("agent-1", { mode: "inherit" }),
    ).toMatchObject({ ok: true, value: { toolAccess: { mode: "inherit" } } });
  });

  it("agent inconnu : 404 ; CEO : verrouillé", async () => {
    const world = createOrganisationWorld();
    await world.put({
      offices: [officeFixture()],
      agents: [agentFixture({ id: "ceo", kind: "ceo" })],
    });
    const set = new SetAgentToolAccess(world.uow, world.clock);
    expect(await set.execute("inconnu", { mode: "inherit" })).toMatchObject({
      ok: false,
      error: { code: "not_found" },
    });
    expect(await set.execute("ceo", { mode: "inherit" })).toMatchObject({
      ok: false,
      error: { code: "ceo_locked" },
    });
  });

  it("pose les verrous dans l'ordre : outils, agent", async () => {
    const world = createOrganisationWorld();
    await world.put({ tools: [A], offices: [officeFixture()], agents: [agentFixture()] });
    const locks: string[] = [];
    await new SetAgentToolAccess(recordLocks(world.uow, locks), world.clock).execute("agent-1", {
      mode: "inherit",
    });
    expect(locks).toEqual(["tools", "agent:agent-1"]);
  });
});

describe("GetEffectiveTools : entreprise ∩ bureau ∩ agent", () => {
  it("calcule l'intersection des trois niveaux", async () => {
    const world = createOrganisationWorld();
    await world.put({
      tools: [A, B, C],
      offices: [officeFixture({ toolAccess: explicit("a", "b") })],
      agents: [agentFixture({ toolAccess: explicit("b", "c") })],
    });
    const result = await new GetEffectiveTools(world.uow).execute("agent-1");
    expect(result).toEqual({ ok: true, value: [B] });
  });

  it("tout en inherit : tous les outils de l'entreprise, y compris un outil ajouté après coup", async () => {
    const world = createOrganisationWorld();
    await world.put({ tools: [A], offices: [officeFixture()], agents: [agentFixture()] });
    await new AddCompanyTool(world.uow).execute({
      kind: "browser",
      name: "Navigateur",
    });
    const result = await new GetEffectiveTools(world.uow).execute("agent-1");
    expect(result.ok && ids(result.value)).toEqual(["a", "browser"]);
  });

  it("un outil ajouté à l'entreprise n'arrive pas dans un bureau explicite", async () => {
    const world = createOrganisationWorld();
    await world.put({
      tools: [A],
      offices: [officeFixture({ toolAccess: explicit("a") })],
      agents: [agentFixture()],
    });
    await new AddCompanyTool(world.uow).execute({ kind: "browser", name: "Navigateur" });
    const result = await new GetEffectiveTools(world.uow).execute("agent-1");
    expect(result.ok && ids(result.value)).toEqual(["a"]);
  });

  it("le CEO n'a aucun outil", async () => {
    const world = createOrganisationWorld();
    await world.put({
      tools: [A],
      offices: [officeFixture()],
      agents: [agentFixture({ id: "ceo", kind: "ceo" })],
    });
    expect(await new GetEffectiveTools(world.uow).execute("ceo")).toEqual({ ok: true, value: [] });
  });

  it("agent inconnu : 404", async () => {
    const world = createOrganisationWorld();
    expect(await new GetEffectiveTools(world.uow).execute("inconnu")).toMatchObject({
      ok: false,
      error: { code: "not_found" },
    });
  });
});
