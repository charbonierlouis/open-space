import { describe, expect, it } from "vitest";
import { err, ok } from "../domain/result";
import { createTool, type ToolDraft, type ToolRef } from "../domain/tool";
import { AddConnectorByAddress, type AddressDetection } from "./add-connector-by-address";
import type { CompanyApiFailure } from "./company-api";
import type { ProbeAnswer, ToolProbeBridge } from "./tool-probe-bridge";
import type { ToolsApi } from "./tools-api";

class FakeProbe implements ToolProbeBridge {
  readonly urls: string[] = [];
  constructor(private readonly answer: ProbeAnswer) {}
  async probe(url: string): Promise<ProbeAnswer> {
    this.urls.push(url);
    return this.answer;
  }
}

function setup(
  answer: ProbeAnswer,
  options: { refuse?: CompanyApiFailure; linked?: boolean } = {},
) {
  const probe = new FakeProbe(answer);
  const added: ToolDraft[] = [];
  const links: ToolRef[] = [];
  const tools: Pick<ToolsApi, "add"> = {
    add: async (draft) => {
      added.push(draft);
      if (options.refuse) return err(options.refuse);
      const created = createTool(draft);
      if (!created.ok) throw new Error("brouillon invalide");
      return ok(created.value);
    },
  };
  const bridge = {
    link: (tool: ToolRef) => {
      links.push(tool);
      return options.linked ?? true;
    },
  };
  return { useCase: new AddConnectorByAddress(probe, tools, bridge), probe, added, links };
}

const URL_OK = "https://mcp.exemple.fr/mcp";

describe("détection d'une adresse", () => {
  it("serveur ouvert : prêt, avec le nom annoncé et le domaine", async () => {
    const { useCase, probe } = setup({ outcome: "open", transport: "http", serverName: "Exemple" });
    expect(await useCase.detect(`  ${URL_OK} `)).toEqual({
      kind: "ready",
      url: URL_OK,
      transport: "http",
      name: "Exemple",
      domain: "mcp.exemple.fr",
      signIn: false,
    });
    expect(probe.urls).toEqual([URL_OK]);
  });

  it("sans nom annoncé, le nom vient du domaine", async () => {
    const { useCase } = setup({ outcome: "open", transport: "sse" });
    expect(await useCase.detect("https://www.exemple.fr/sse")).toMatchObject({
      kind: "ready",
      transport: "sse",
      name: "exemple.fr",
    });
  });

  it("oauth : prêt, avec la connexion par le service ; transport par la règle /sse s'il manque", async () => {
    const { useCase } = setup({ outcome: "oauth" });
    expect(await useCase.detect("https://exemple.fr/sse")).toMatchObject({
      kind: "ready",
      signIn: true,
      transport: "sse",
    });
  });

  it("clé requise : le nom et l'adresse sont gardés pour « Avancé »", async () => {
    const { useCase } = setup({ outcome: "key_required", transport: "http" });
    expect(await useCase.detect(URL_OK)).toEqual({
      kind: "key_required",
      url: URL_OK,
      transport: "http",
      name: "mcp.exemple.fr",
    });
  });

  it.each(["not_mcp", "unreachable", "invalid", "forbidden_address", "rate_limited"] as const)(
    "%s : refus, rien d'autre",
    async (outcome) => {
      const { useCase } = setup({ outcome });
      expect(await useCase.detect(URL_OK)).toEqual({ kind: "refused", reason: outcome });
    },
  );

  it.each(["not_linked", "timeout", "failed"] as const)(
    "%s (bridge) : refus avec cette raison",
    async (outcome) => {
      const { useCase } = setup({ outcome });
      expect(await useCase.detect(URL_OK)).toEqual({ kind: "refused", reason: outcome });
    },
  );

  it("adresse vide : refusée « invalide » sans solliciter le bridge", async () => {
    const { useCase, probe } = setup({ outcome: "open", transport: "http" });
    expect(await useCase.detect("   ")).toEqual({ kind: "refused", reason: "invalid" });
    expect(probe.urls).toEqual([]);
  });
});

describe("« Connecter » : ajout puis liaison", () => {
  it("oauth : ajoute le connecteur http puis demande la liaison (le serveur décide)", async () => {
    const { useCase, added, links } = setup({ outcome: "oauth", transport: "http" });
    const outcome = await useCase.connect({ url: URL_OK, name: "Exemple", existing: [] });
    expect(added).toEqual([{ kind: "connector", name: "Exemple", transport: "http", url: URL_OK }]);
    expect(outcome).toMatchObject({ kind: "connected", linkRequested: true });
    expect(links.map((tool) => tool.id)).toEqual(["exemple"]);
  });

  it("open : ajoute puis demande la liaison", async () => {
    const { useCase, added, links } = setup({ outcome: "open", transport: "sse" });
    await useCase.connect({ url: URL_OK, name: "Exemple", existing: [] });
    expect(added[0]).toMatchObject({ transport: "sse" });
    expect(links).toHaveLength(1);
  });

  it("une détection déjà faite n'est pas refaite (le budget de sondes est limité)", async () => {
    const { useCase, probe } = setup({ outcome: "open", transport: "http" });
    const detection = (await useCase.detect(URL_OK)) as AddressDetection;
    await useCase.connect({ url: URL_OK, name: "Exemple", existing: [], detection });
    expect(probe.urls).toEqual([URL_OK]);
  });

  it("la liaison non partie est signalée, l'outil reste ajouté", async () => {
    const { useCase } = setup({ outcome: "open", transport: "http" }, { linked: false });
    expect(await useCase.connect({ url: URL_OK, name: "Exemple", existing: [] })).toMatchObject({
      kind: "connected",
      linkRequested: false,
    });
  });

  it("clé requise : rien n'est ajouté ni lié, l'écran ouvre « Avancé »", async () => {
    const { useCase, added, links } = setup({ outcome: "key_required" });
    expect(await useCase.connect({ url: URL_OK, name: "Exemple", existing: [] })).toMatchObject({
      kind: "key_required",
      url: URL_OK,
    });
    expect(added).toEqual([]);
    expect(links).toEqual([]);
  });

  it.each(["not_mcp", "unreachable", "invalid", "forbidden_address", "rate_limited"] as const)(
    "%s : rien n'est ajouté ni lié",
    async (outcome) => {
      const { useCase, added, links } = setup({ outcome });
      expect(await useCase.connect({ url: URL_OK, name: "X", existing: [] })).toEqual({
        kind: "refused",
        reason: outcome,
      });
      expect(added).toEqual([]);
      expect(links).toEqual([]);
    },
  );
});

describe("« Connecter » : refus du domaine et de l'API", () => {
  const open: ProbeAnswer = { outcome: "open", transport: "http" };

  it("un nom déjà pris est signalé (tool_exists), rien n'est ajouté", async () => {
    const { useCase, added, links } = setup(open);
    const existing = [
      createTool({
        kind: "connector",
        name: "Exemple",
        transport: "http",
        url: "https://a.fr/mcp",
      }),
    ];
    const taken = existing[0]!;
    if (!taken.ok) throw new Error("brouillon invalide");
    const outcome = await useCase.connect({
      url: URL_OK,
      name: "Exemple",
      existing: [taken.value],
    });
    expect(outcome).toMatchObject({ kind: "rejected", error: { code: "tool_exists" } });
    expect(added).toEqual([]);
    expect(links).toEqual([]);
  });

  it("un nom vide est refusé par le domaine (même validation que addTool)", async () => {
    const { useCase, added } = setup(open);
    const outcome = await useCase.connect({ url: URL_OK, name: "  ", existing: [] });
    expect(outcome).toMatchObject({ kind: "rejected", error: { code: "invalid", field: "name" } });
    expect(added).toEqual([]);
  });

  it("le refus de l'API arrête tout : la liaison n'est pas demandée", async () => {
    const failure: CompanyApiFailure = { kind: "unavailable" };
    const { useCase, links } = setup(open, { refuse: failure });
    expect(await useCase.connect({ url: URL_OK, name: "Exemple", existing: [] })).toEqual({
      kind: "failed",
      error: failure,
    });
    expect(links).toEqual([]);
  });
});
