import { MAX_COMPANY_TOOLS } from "@open-space/shared/domain";
import { describe, expect, it } from "vitest";
import { SequentialIdGenerator } from "../../../testing/sequential-id-generator";
import type { ToolDraft, ToolRef } from "../domain/tool";
import type { DiscoveryReport, ImportEntry } from "../domain/tool-import";
import { ImportInstalledTools, type ToolImportTarget } from "./import-installed-tools";
import type { ToolSecretsPort } from "./tool-discovery-bridge";
import { EMPTY_IMPORT_SELECTION, toggleEntry, toggleKeepSecrets } from "./tool-import-list";

const http = (id: string, url: string): ToolRef => ({
  id,
  kind: "connector",
  name: id,
  transport: "http",
  url,
});

const ok = (tool: ToolRef, over: Partial<ImportEntry> = {}): ImportEntry =>
  ({
    entryId: `e-${tool.id}`,
    origins: [{ source: "claude_code_user" }],
    secretCount: 0,
    storableSecretCount: 0,
    importable: true,
    tool,
    ...over,
  }) as ImportEntry;

const refused = (name: string): ImportEntry =>
  ({
    entryId: `e-${name}`,
    origins: [{ source: "claude_code_user" }],
    secretCount: 0,
    storableSecretCount: 0,
    importable: false,
    refusal: "secret_in_args",
    kind: "connector",
    name,
  }) as ImportEntry;

const report = (entries: ImportEntry[]): DiscoveryReport => ({
  sources: [{ source: "claude_code_user", state: "ok" }],
  entries,
  truncated: false,
});

class FakeTarget implements ToolImportTarget {
  readonly added: { draft: ToolDraft; tool: ToolRef }[] = [];
  failing = new Map<string, string>();
  async add(draft: ToolDraft, tool: ToolRef) {
    const message = this.failing.get(tool.id);
    if (message) return { message };
    this.added.push({ draft, tool });
    return null;
  }
}

class FakeSecrets implements ToolSecretsPort {
  readonly sent: { requestId: string; entries: { entryId: string; toolId: string }[] }[] = [];
  accepts = true;
  storeSecrets(requestId: string, entries: { entryId: string; toolId: string }[]) {
    if (!this.accepts) return false;
    this.sent.push({ requestId, entries });
    return true;
  }
}

const select = (...entryIds: string[]) => entryIds.reduce(toggleEntry, EMPTY_IMPORT_SELECTION);

function setup() {
  const target = new FakeTarget();
  const secrets = new FakeSecrets();
  const useCase = new ImportInstalledTools({
    target,
    secrets,
    ids: new SequentialIdGenerator("req"),
  });
  return { target, secrets, useCase };
}

describe("ImportInstalledTools (#148)", () => {
  it("n'ajoute rien tant que rien n'est coché", async () => {
    const { target, secrets, useCase } = setup();
    const outcome = await useCase.execute({
      report: report([ok(http("a", "https://a.example.com"))]),
      existing: [],
      selection: EMPTY_IMPORT_SELECTION,
    });
    expect(target.added).toEqual([]);
    expect(secrets.sent).toEqual([]);
    expect(outcome.added).toEqual([]);
    expect(outcome.failed).toEqual([]);
  });

  it("ajoute seulement les entrées cochées, par l'ajout existant, dans l'ordre", async () => {
    const { target, useCase } = setup();
    const outcome = await useCase.execute({
      report: report([
        ok(http("a", "https://a.example.com")),
        ok(http("b", "https://b.example.com")),
        ok(http("c", "https://c.example.com")),
      ]),
      existing: [],
      selection: select("e-c", "e-a"),
    });
    expect(target.added.map((a) => a.tool.id)).toEqual(["a", "c"]);
    expect(outcome.added.map((a) => a.entryId)).toEqual(["e-a", "e-c"]);
    expect(target.added[0]!.draft).toEqual({
      id: "a",
      kind: "connector",
      name: "a",
      transport: "http",
      url: "https://a.example.com",
    });
  });

  it("ne vise que les outils de l'entreprise : un seul port d'ajout", async () => {
    const { target, useCase } = setup();
    await useCase.execute({
      report: report([ok(http("a", "https://a.example.com"))]),
      existing: [],
      selection: select("e-a"),
    });
    expect(target.added).toHaveLength(1);
  });

  it("ignore une entrée non importable même cochée", async () => {
    const { target, useCase } = setup();
    const outcome = await useCase.execute({
      report: report([refused("x")]),
      existing: [],
      selection: select("e-x"),
    });
    expect(target.added).toEqual([]);
    expect(outcome.added).toEqual([]);
  });

  it("n'ajoute pas une seconde fois un doublon de l'entreprise", async () => {
    const { target, useCase } = setup();
    const outcome = await useCase.execute({
      report: report([ok(http("a", "https://a.example.com/"))]),
      existing: [http("deja", "https://a.example.com")],
      selection: select("e-a"),
    });
    expect(target.added).toEqual([]);
    expect(outcome.added).toEqual([]);
  });

  it("choisit un identifiant libre quand celui qui est suggéré existe déjà", async () => {
    const { target, useCase } = setup();
    await useCase.execute({
      report: report([
        ok(http("github", "https://a.example.com")),
        { ...ok(http("github", "https://b.example.com")), entryId: "e-github-2" },
      ]),
      existing: [http("github", "https://autre.example.com")],
      selection: select("e-github", "e-github-2"),
    });
    expect(target.added.map((a) => a.tool.id)).toEqual(["github-2", "github-3"]);
  });

  it("applique la validation du domaine : une référence invalide est un échec, pas un ajout", async () => {
    const { target, useCase } = setup();
    const bad = ok({ ...http("a", "http://example.com/mcp") });
    const outcome = await useCase.execute({
      report: report([bad, ok(http("b", "https://b.example.com"))]),
      existing: [],
      selection: select("e-a", "e-b"),
    });
    expect(target.added.map((a) => a.tool.id)).toEqual(["b"]);
    expect(outcome.failed).toEqual([
      { entryId: "e-a", name: "a", message: expect.stringContaining("https") },
    ]);
  });

  it("respecte MAX_COMPANY_TOOLS : un échec partiel est rapporté, les premiers sont ajoutés", async () => {
    const { target, useCase } = setup();
    const existing = Array.from({ length: MAX_COMPANY_TOOLS - 1 }, (_, i) =>
      http(`outil-${i}`, `https://e${i}.example.com`),
    );
    const outcome = await useCase.execute({
      report: report([
        ok(http("a", "https://a.example.com")),
        ok(http("b", "https://b.example.com")),
      ]),
      existing,
      selection: select("e-a", "e-b"),
    });
    expect(outcome.added.map((a) => a.entryId)).toEqual(["e-a"]);
    expect(outcome.failed).toHaveLength(1);
    expect(outcome.failed[0]).toMatchObject({ entryId: "e-b" });
    expect(outcome.failed[0]!.message).toContain(String(MAX_COMPANY_TOOLS));
    expect(target.added).toHaveLength(1);
  });

  it("rapporte l'échec du serveur pour une entrée et continue avec les suivantes", async () => {
    const { target, useCase } = setup();
    target.failing.set("a", "Le serveur a refusé.");
    const outcome = await useCase.execute({
      report: report([
        ok(http("a", "https://a.example.com")),
        ok(http("b", "https://b.example.com")),
      ]),
      existing: [],
      selection: select("e-a", "e-b"),
    });
    expect(outcome.failed).toEqual([
      { entryId: "e-a", name: "a", message: "Le serveur a refusé." },
    ]);
    expect(outcome.added.map((a) => a.entryId)).toEqual(["e-b"]);
  });

  it("deux entrées de même référence cochées : la seconde n'est pas ajoutée", async () => {
    const { target, useCase } = setup();
    const outcome = await useCase.execute({
      report: report([
        ok(http("a", "https://a.example.com")),
        { ...ok(http("b", "https://a.example.com")), entryId: "e-b" },
      ]),
      existing: [],
      selection: select("e-a", "e-b"),
    });
    expect(target.added.map((a) => a.tool.id)).toEqual(["a"]);
    expect(outcome.failed).toHaveLength(1);
  });
});

describe("ImportInstalledTools : secrets (#148)", () => {
  const withSecrets = (id: string, n: number) =>
    ok(http(id, `https://${id}.example.com`), {
      secretCount: n,
      storableSecretCount: n,
    });

  it("n'envoie rien au coffre si « Les garder dans le coffre local » n'est pas coché", async () => {
    const { secrets, useCase } = setup();
    const outcome = await useCase.execute({
      report: report([withSecrets("a", 2)]),
      existing: [],
      selection: select("e-a"),
    });
    expect(secrets.sent).toEqual([]);
    expect(outcome.secrets).toEqual({ requested: 0, requestId: null, sent: true });
  });

  it("range les secrets des seules entrées cochées ET ajoutées, sous l'identifiant créé", async () => {
    const { secrets, useCase } = setup();
    const selection = toggleKeepSecrets(
      toggleKeepSecrets(select("e-a", "e-b", "e-c"), "e-a"),
      "e-c",
    );
    const outcome = await useCase.execute({
      report: report([withSecrets("a", 1), withSecrets("b", 3), withSecrets("c", 1)]),
      existing: [http("a", "https://autre.example.com")],
      selection,
    });
    expect(secrets.sent).toEqual([
      {
        requestId: "req-1",
        entries: [
          { entryId: "e-a", toolId: "a-2" },
          { entryId: "e-c", toolId: "c" },
        ],
      },
    ]);
    expect(outcome.secrets).toEqual({ requested: 2, requestId: "req-1", sent: true });
  });

  it("n'envoie jamais tools.store_secrets pour une entrée sans secret rangeable", async () => {
    const { secrets, useCase } = setup();
    const onlyUrlSecrets = ok(http("a", "https://a.example.com"), {
      secretCount: 2,
      storableSecretCount: 0,
    });
    const selection = toggleKeepSecrets(select("e-a"), "e-a");
    const outcome = await useCase.execute({
      report: report([onlyUrlSecrets]),
      existing: [],
      selection,
    });
    expect(outcome.added).toHaveLength(1);
    expect(secrets.sent).toEqual([]);
    expect(outcome.secrets).toEqual({ requested: 0, requestId: null, sent: true });
  });

  it("ne range pas les secrets d'une entrée dont l'ajout a échoué", async () => {
    const { target, secrets, useCase } = setup();
    target.failing.set("a", "refusé");
    const selection = toggleKeepSecrets(select("e-a"), "e-a");
    const outcome = await useCase.execute({
      report: report([withSecrets("a", 1)]),
      existing: [],
      selection,
    });
    expect(secrets.sent).toEqual([]);
    expect(outcome.secrets.requested).toBe(0);
  });

  it("ne range rien pour une entrée sans secret", async () => {
    const { secrets, useCase } = setup();
    const selection = toggleKeepSecrets(select("e-a"), "e-a");
    await useCase.execute({
      report: report([withSecrets("a", 0)]),
      existing: [],
      selection,
    });
    expect(secrets.sent).toEqual([]);
  });

  it("signale que la demande n'est pas partie quand le bridge ne répond plus", async () => {
    const { secrets, useCase } = setup();
    secrets.accepts = false;
    const selection = toggleKeepSecrets(select("e-a"), "e-a");
    const outcome = await useCase.execute({
      report: report([withSecrets("a", 1)]),
      existing: [],
      selection,
    });
    expect(outcome.added).toHaveLength(1);
    expect(outcome.secrets).toEqual({ requested: 1, requestId: "req-1", sent: false });
  });

  it("l'outil est ajouté sans aucun secret : le brouillon est une liste fermée de champs", async () => {
    const { target, useCase } = setup();
    await useCase.execute({
      report: report([withSecrets("a", 3)]),
      existing: [],
      selection: toggleKeepSecrets(select("e-a"), "e-a"),
    });
    expect(Object.keys(target.added[0]!.draft).sort()).toEqual([
      "id",
      "kind",
      "name",
      "transport",
      "url",
    ]);
  });
});
