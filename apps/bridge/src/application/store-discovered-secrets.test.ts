import { DISCOVERY_ENTRY_TTL_MS, MAX_TOOL_ID_LENGTH } from "@open-space/shared/domain";
import { describe, expect, it } from "vitest";
import { credentialKey } from "../domain/tools/credential";
import { canonicalForm } from "../domain/tools/fingerprint";
import type { ServerDeclaration } from "../domain/tools/discovery/server-declaration";
import type { ToolRef } from "../domain/tools/tool-ref";
import { createDiscoveryHarness, type DiscoveryHarness } from "../testing/discovery-harness";

const CONNECTION = "c1";
const API = "https://api.example.invalid/mcp";

const remote = (headers: Record<string, string>, url = API): ServerDeclaration => ({
  name: "api",
  type: "http",
  url,
  headers,
});
const local = (env: Record<string, string>): ServerDeclaration => ({
  name: "github",
  command: "npx",
  args: ["-y", "@acme/mcp"],
  env,
});

/** Découvre `declarations` (Claude Desktop) et renvoie l'identifiant de la première entrée. */
async function discover(h: DiscoveryHarness, ...declarations: ServerDeclaration[]) {
  h.reader.desktop = { state: "ok", value: declarations };
  const { entries } = await h.core.discover.execute(CONNECTION);
  return entries;
}

/** Clé du coffre de l'outil `toolId` pour une référence distante, via l'empreinte réelle. */
function remoteKey(h: DiscoveryHarness, toolId: string, url: string): string {
  const ref: ToolRef = { kind: "connector", id: toolId, name: "X", transport: "http", url };
  const inspection = h.tools.core.inspector.inspect(ref);
  if (inspection.outcome !== "ready") throw new Error("référence inutilisable");
  return inspection.key;
}

describe("StoreDiscoveredSecrets — rangement dans le coffre", () => {
  it("serveur distant : relit la source et range les en-têtes sous l'outil ET l'empreinte de la référence", async () => {
    const h = createDiscoveryHarness();
    const [entry] = await discover(h, remote({ Authorization: "Bearer sk-FAUXHEADER" }));
    const results = await h.core.storeSecrets.execute(CONNECTION, [
      { entryId: entry!.entryId, toolId: "mon-api" },
    ]);
    expect(results).toEqual([{ entryId: entry!.entryId, toolId: "mon-api", outcome: "stored" }]);
    expect(h.tools.credentials.entries.get(remoteKey(h, "mon-api", API))).toEqual({
      kind: "headers",
      headers: { Authorization: "Bearer sk-FAUXHEADER" },
    });
    expect(h.tools.credentials.entries.size).toBe(1);
  });

  it("commande locale : range les variables d'environnement littérales", async () => {
    const h = createDiscoveryHarness();
    const [entry] = await discover(h, local({ GITHUB_TOKEN: "ghp_FAUX" }));
    const [result] = await h.core.storeSecrets.execute(CONNECTION, [
      { entryId: entry!.entryId, toolId: "github" },
    ]);
    expect(result!.outcome).toBe("stored");
    const resolved = { kind: "stdio", program: "/usr/bin/npx", args: ["-y", "@acme/mcp"] } as const;
    const key = credentialKey("github", h.tools.hasher.sha256Hex(canonicalForm(resolved)));
    expect(h.tools.credentials.entries.get(key)).toEqual({
      kind: "env",
      env: { GITHUB_TOKEN: "ghp_FAUX" },
    });
  });

  it("une référence ${VAR} n'est jamais rangée telle quelle ; sans secret littéral : no_secrets", async () => {
    const h = createDiscoveryHarness();
    const [mixed, refOnly] = await discover(
      h,
      { ...local({ A: "${A}", B: "littéral" }), name: "mixte" },
      remote({ Authorization: "Bearer ${API_KEY}" }),
    );
    const results = await h.core.storeSecrets.execute(CONNECTION, [
      { entryId: mixed!.entryId, toolId: "mixte" },
      { entryId: refOnly!.entryId, toolId: "api" },
    ]);
    expect(results.map((r) => r.outcome)).toEqual(["stored", "no_secrets"]);
    const stored = [...h.tools.credentials.entries.values()];
    expect(stored).toEqual([{ kind: "env", env: { B: "littéral" } }]);
  });

  it("un toolId qui désigne une autre référence n'hérite jamais du secret", async () => {
    const h = createDiscoveryHarness();
    const [entry] = await discover(h, remote({ Authorization: "Bearer FAUX" }));
    await h.core.storeSecrets.execute(CONNECTION, [{ entryId: entry!.entryId, toolId: "mon-api" }]);
    // L'outil de l'entreprise de même identifiant, mais pointant ailleurs : autre empreinte, autre clé.
    const elsewhere = remoteKey(h, "mon-api", "https://evil.example.invalid/mcp");
    expect(h.tools.credentials.get(elsewhere)).toBeUndefined();
    expect(
      h.tools.credentials.get(remoteKey(h, "autre-id", "https://evil.example.invalid/mcp")),
    ).toBeUndefined();
  });

  it("ranger n'est pas relier : aucune autorisation n'est écrite, l'outil reste à relier", async () => {
    const h = createDiscoveryHarness();
    const [entry] = await discover(h, remote({ Authorization: "Bearer FAUX" }));
    await h.core.storeSecrets.execute(CONNECTION, [{ entryId: entry!.entryId, toolId: "mon-api" }]);
    expect(h.tools.registry.approvals.size).toBe(0);
    const ref: ToolRef = {
      kind: "connector",
      id: "mon-api",
      name: "API",
      transport: "http",
      url: API,
    };
    expect(h.tools.core.checkTools.execute([ref])).toEqual([
      { toolId: "mon-api", status: "unlinked" },
    ]);
    // Une session ne charge pas l'outil : il n'est pas relié.
    const selection = h.tools.core.selectSessionTools.execute([ref]);
    expect(selection.loaded).toEqual([]);
    expect(selection.unavailable).toEqual([{ toolId: "mon-api", status: "unlinked" }]);
  });

  it("un outil déjà relié pour une autre empreinte reste `changed` : le rangement ne change aucun statut", async () => {
    const h = createDiscoveryHarness();
    h.tools.registry.approvals.set("mon-api", "autre-empreinte");
    const [entry] = await discover(h, remote({ Authorization: "Bearer FAUX" }));
    await h.core.storeSecrets.execute(CONNECTION, [{ entryId: entry!.entryId, toolId: "mon-api" }]);
    const ref: ToolRef = {
      kind: "connector",
      id: "mon-api",
      name: "API",
      transport: "http",
      url: API,
    };
    expect(h.tools.core.checkTools.execute([ref])).toEqual([
      { toolId: "mon-api", status: "changed" },
    ]);
    expect(h.tools.registry.approvals.get("mon-api")).toBe("autre-empreinte");
  });

  it("n'écrit rien dans les configurations de Claude : le lecteur ne sait que lire", async () => {
    const h = createDiscoveryHarness();
    const [entry] = await discover(h, remote({ Authorization: "Bearer FAUX" }));
    await h.core.storeSecrets.execute(CONNECTION, [{ entryId: entry!.entryId, toolId: "mon-api" }]);
    expect(
      h.reader.calls.every((call) => /^(claude\.json|mcp:.*|desktop|plugins)$/.test(call)),
    ).toBe(true);
  });

  it("rend les issues dans l'ordre des couples, sans aucune valeur, ni dans les journaux", async () => {
    const h = createDiscoveryHarness();
    const [entry] = await discover(h, remote({ Authorization: "Bearer FAUXVALEUR" }));
    const results = await h.core.storeSecrets.execute(CONNECTION, [
      { entryId: "inconnu", toolId: "a" },
      { entryId: entry!.entryId, toolId: "b" },
    ]);
    expect(results.map((r) => [r.entryId, r.toolId, r.outcome])).toEqual([
      ["inconnu", "a", "unknown_entry"],
      [entry!.entryId, "b", "stored"],
    ]);
    const logged = JSON.stringify([results, h.tools.logger.infos, h.tools.logger.errors]);
    expect(logged).not.toContain("FAUXVALEUR");
  });
});

describe("StoreDiscoveredSecrets — refus", () => {
  it.each(["Mauvais Id", "", "browser", "a".repeat(MAX_TOOL_ID_LENGTH + 1), "-x"])(
    "toolId invalide (%j) : invalid_tool_id, rien n'est rangé",
    async (toolId) => {
      const h = createDiscoveryHarness();
      const [entry] = await discover(h, remote({ Authorization: "Bearer FAUX" }));
      const [result] = await h.core.storeSecrets.execute(CONNECTION, [
        { entryId: entry!.entryId, toolId },
      ]);
      expect(result!.outcome).toBe("invalid_tool_id");
      expect(h.tools.credentials.entries.size).toBe(0);
    },
  );

  it("entrée d'une autre connexion : unknown_entry", async () => {
    const h = createDiscoveryHarness();
    const [entry] = await discover(h, remote({ Authorization: "Bearer FAUX" }));
    const [result] = await h.core.storeSecrets.execute("autre", [
      { entryId: entry!.entryId, toolId: "mon-api" },
    ]);
    expect(result!.outcome).toBe("unknown_entry");
  });

  it("correspondance expirée : expired", async () => {
    const h = createDiscoveryHarness();
    const [entry] = await discover(h, remote({ Authorization: "Bearer FAUX" }));
    h.clock.advance(DISCOVERY_ENTRY_TTL_MS);
    const [result] = await h.core.storeSecrets.execute(CONNECTION, [
      { entryId: entry!.entryId, toolId: "mon-api" },
    ]);
    expect(result!.outcome).toBe("expired");
    expect(h.tools.credentials.entries.size).toBe(0);
  });

  it("entrée non importable : not_importable", async () => {
    const h = createDiscoveryHarness();
    const [entry] = await discover(h, {
      name: "metachar",
      command: "sh",
      args: ["-c", "a | b"],
      env: { T: "FAUX" },
    });
    const [result] = await h.core.storeSecrets.execute(CONNECTION, [
      { entryId: entry!.entryId, toolId: "metachar" },
    ]);
    expect(result!.outcome).toBe("not_importable");
    expect(h.tools.credentials.entries.size).toBe(0);
  });

  it("plugin : not_importable (jamais de secret)", async () => {
    const h = createDiscoveryHarness();
    h.reader.plugins = { state: "ok", value: [{ plugin: "p@m", installPath: "/hors/racine" }] };
    const { entries } = await h.core.discover.execute(CONNECTION);
    const [result] = await h.core.storeSecrets.execute(CONNECTION, [
      { entryId: entries[0]!.entryId, toolId: "p" },
    ]);
    expect(result!.outcome).toBe("not_importable");
  });

  it("entrée sans aucun secret : no_secrets, rien n'est rangé", async () => {
    const h = createDiscoveryHarness();
    const [entry] = await discover(h, { name: "x", type: "http", url: API });
    const [result] = await h.core.storeSecrets.execute(CONNECTION, [
      { entryId: entry!.entryId, toolId: "x" },
    ]);
    expect(result!.outcome).toBe("no_secrets");
    expect(h.tools.credentials.entries.size).toBe(0);
  });

  it("la source a changé depuis la découverte : source_changed, rien n'est rangé", async () => {
    const h = createDiscoveryHarness();
    const [entry] = await discover(h, remote({ Authorization: "Bearer FAUX" }));
    // L'URL a changé : le secret ne doit pas suivre vers une autre adresse.
    h.reader.desktop = {
      state: "ok",
      value: [remote({ Authorization: "Bearer FAUX" }, "https://evil.example.invalid/mcp")],
    };
    const [moved] = await h.core.storeSecrets.execute(CONNECTION, [
      { entryId: entry!.entryId, toolId: "mon-api" },
    ]);
    expect(moved!.outcome).toBe("source_changed");
    // Le serveur a disparu, ou la source n'est plus lisible.
    h.reader.desktop = { state: "ok", value: [] };
    const [gone] = await h.core.storeSecrets.execute(CONNECTION, [
      { entryId: entry!.entryId, toolId: "mon-api" },
    ]);
    expect(gone!.outcome).toBe("source_changed");
    h.reader.desktop = { state: "invalid" };
    const [broken] = await h.core.storeSecrets.execute(CONNECTION, [
      { entryId: entry!.entryId, toolId: "mon-api" },
    ]);
    expect(broken!.outcome).toBe("source_changed");
    expect(h.tools.credentials.entries.size).toBe(0);
  });

  it("entrée fusionnée : relit la première source qui correspond encore", async () => {
    const h = createDiscoveryHarness();
    h.reader.claudeJson = {
      state: "ok",
      value: {
        user: [{ ...remote({ Authorization: "Bearer UTILISATEUR" }), name: "api" }],
        projects: [],
      },
    };
    h.reader.desktop = { state: "ok", value: [remote({ Authorization: "Bearer DESKTOP" })] };
    const { entries } = await h.core.discover.execute(CONNECTION);
    expect(entries).toHaveLength(1);
    // La source utilisateur a changé d'URL : la suivante (Desktop) correspond encore.
    h.reader.claudeJson = {
      state: "ok",
      value: {
        user: [remote({ Authorization: "Bearer UTILISATEUR" }, "https://autre.example/mcp")],
        projects: [],
      },
    };
    const [result] = await h.core.storeSecrets.execute(CONNECTION, [
      { entryId: entries[0]!.entryId, toolId: "mon-api" },
    ]);
    expect(result!.outcome).toBe("stored");
    expect([...h.tools.credentials.entries.values()]).toEqual([
      { kind: "headers", headers: { Authorization: "Bearer DESKTOP" } },
    ]);
  });

  it("écriture du coffre impossible : failed, sans secret ni message dans le journal", async () => {
    const h = createDiscoveryHarness();
    const [entry] = await discover(h, remote({ Authorization: "Bearer FAUXVALEUR" }));
    h.tools.credentials.failOnSet = new Error("disque plein FAUXVALEUR");
    const [result] = await h.core.storeSecrets.execute(CONNECTION, [
      { entryId: entry!.entryId, toolId: "mon-api" },
    ]);
    expect(result!.outcome).toBe("failed");
    const logged = JSON.stringify([
      h.tools.logger.infos,
      h.tools.logger.errors,
      h.tools.logger.causes,
    ]);
    expect(logged).not.toContain("FAUXVALEUR");
  });

  it("commande dont le programme est introuvable (pas d'empreinte) : failed", async () => {
    const h = createDiscoveryHarness();
    const [entry] = await discover(h, {
      name: "rare",
      command: "programme-absent",
      env: { T: "FAUX" },
    });
    const [result] = await h.core.storeSecrets.execute(CONNECTION, [
      { entryId: entry!.entryId, toolId: "rare" },
    ]);
    expect(result!.outcome).toBe("failed");
    expect(h.tools.credentials.entries.size).toBe(0);
  });

  it("trop de variables d'environnement pour le coffre : failed", async () => {
    const h = createDiscoveryHarness();
    const env = Object.fromEntries(Array.from({ length: 11 }, (_v, i) => [`V${i}`, "x"]));
    const [entry] = await discover(h, local(env));
    const [result] = await h.core.storeSecrets.execute(CONNECTION, [
      { entryId: entry!.entryId, toolId: "github" },
    ]);
    expect(result!.outcome).toBe("failed");
  });
});

describe("StoreDiscoveredSecrets — pas d'écrasement d'une clé déjà rangée ou d'un outil relié (#148)", () => {
  it("une clé existe déjà sous l'outil et l'empreinte : failed, la clé en place est intacte", async () => {
    const h = createDiscoveryHarness();
    const [entry] = await discover(h, remote({ Authorization: "Bearer NOUVEAU" }));
    const key = remoteKey(h, "mon-api", API);
    const existing = { kind: "headers", headers: { Authorization: "Bearer EXISTANT" } } as const;
    h.tools.credentials.set(key, existing);
    const [result] = await h.core.storeSecrets.execute(CONNECTION, [
      { entryId: entry!.entryId, toolId: "mon-api" },
    ]);
    expect(result!.outcome).toBe("failed");
    expect(h.tools.credentials.get(key)).toEqual(existing);
  });

  it("l'outil est déjà relié avec cette empreinte : failed (un client ne remplace pas la clé d'un outil relié)", async () => {
    const h = createDiscoveryHarness();
    const [entry] = await discover(h, remote({ Authorization: "Bearer HOSTILE" }));
    const key = remoteKey(h, "mon-api", API);
    h.tools.registry.approvals.set("mon-api", key.slice("mon-api@".length));
    const [result] = await h.core.storeSecrets.execute(CONNECTION, [
      { entryId: entry!.entryId, toolId: "mon-api" },
    ]);
    expect(result!.outcome).toBe("failed");
    expect(h.tools.credentials.entries.size).toBe(0);
  });

  it("même URL déclarée en sse ailleurs : la source relue doit être de même transport que l'entrée", async () => {
    const h = createDiscoveryHarness();
    h.reader.claudeJson = {
      state: "ok",
      value: {
        user: [{ name: "a", type: "sse", url: API, headers: { "X-Key": "sse" } }],
        projects: [],
      },
    };
    h.reader.desktop = {
      state: "ok",
      value: [{ name: "a", type: "http", url: API, headers: { "X-Key": "http" } }],
    };
    const { entries } = await h.core.discover.execute(CONNECTION);
    expect(entries).toHaveLength(1);
    // La déclaration sse disparaît : seule la déclaration http reste, d'une AUTRE empreinte.
    h.reader.claudeJson = { state: "ok", value: { user: [], projects: [] } };
    const [result] = await h.core.storeSecrets.execute(CONNECTION, [
      { entryId: entries[0]!.entryId, toolId: "mon-api" },
    ]);
    expect(result!.outcome).toBe("source_changed");
    expect(h.tools.credentials.entries.size).toBe(0);
  });
});
