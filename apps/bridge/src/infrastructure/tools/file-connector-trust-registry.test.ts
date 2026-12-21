import { mkdtempSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { FileConnectorTrustRegistry } from "./file-connector-trust-registry";

let root: string;
let file: string;
beforeEach(() => {
  root = realpathSync(mkdtempSync(path.join(tmpdir(), "os-trust-")));
  file = path.join(root, ".open-space", "connector-trust.json");
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

const figma = { source: "user", name: "figma", fingerprint: "f1" } as const;

describe("FileConnectorTrustRegistry (#296)", () => {
  it("vide au départ ; trust persiste (0600) et se relit", () => {
    const registry = new FileConnectorTrustRegistry(file);
    expect(registry.isTrusted(figma)).toBe(false);
    registry.trust(figma);
    expect(registry.isTrusted(figma)).toBe(true);
    if (process.platform !== "win32") expect(statSync(file).mode & 0o777).toBe(0o600);
    expect(new FileConnectorTrustRegistry(file).isTrusted(figma)).toBe(true);
  });

  it("autre empreinte, autre source ou autre nom : pas autorisé", () => {
    const registry = new FileConnectorTrustRegistry(file);
    registry.trust(figma);
    expect(registry.isTrusted({ ...figma, fingerprint: "f2" })).toBe(false);
    expect(registry.isTrusted({ ...figma, source: "claudeai" })).toBe(false);
    expect(registry.isTrusted({ ...figma, name: "autre" })).toBe(false);
  });

  it("une nouvelle empreinte remplace l'ancienne pour le même (source, nom)", () => {
    const registry = new FileConnectorTrustRegistry(file);
    registry.trust(figma);
    registry.trust({ ...figma, fingerprint: "f2" });
    const reread = new FileConnectorTrustRegistry(file);
    expect(reread.isTrusted(figma)).toBe(false);
    expect(reread.list()).toEqual([{ ...figma, fingerprint: "f2" }]);
  });

  it("forget retire le nom quelle que soit l'empreinte, sur disque aussi", () => {
    const registry = new FileConnectorTrustRegistry(file);
    registry.trust(figma);
    registry.forget("user", "figma");
    expect(registry.isTrusted(figma)).toBe(false);
    expect(new FileConnectorTrustRegistry(file).list()).toEqual([]);
  });

  it("fichier corrompu : rien n'est autorisé, sans lever", () => {
    new FileConnectorTrustRegistry(file).trust(figma);
    writeFileSync(file, "{pas du json");
    const registry = new FileConnectorTrustRegistry(file);
    expect(registry.isTrusted(figma)).toBe(false);
    expect(registry.list()).toEqual([]);
  });

  it("entrées invalides ignorées (portée managed, empreinte vide, types faux)", () => {
    new FileConnectorTrustRegistry(file).trust(figma);
    writeFileSync(
      file,
      JSON.stringify({
        version: 1,
        servers: [
          { source: "managed", name: "a", fingerprint: "f" },
          { source: "user", name: "b", fingerprint: "" },
          { source: "user", name: 3, fingerprint: "f" },
          "x",
          { source: "user", name: "ok", fingerprint: "f" },
        ],
      }),
    );
    expect(new FileConnectorTrustRegistry(file).list()).toEqual([
      { source: "user", name: "ok", fingerprint: "f" },
    ]);
  });

  it("une écriture impossible lève et n'autorise rien en mémoire", () => {
    writeFileSync(path.join(root, ".open-space-bloque"), "x");
    const registry = new FileConnectorTrustRegistry(
      path.join(root, ".open-space-bloque", "t.json"),
    );
    expect(() => registry.trust(figma)).toThrow();
    expect(registry.isTrusted(figma)).toBe(false);
  });

  it("le fichier ne contient que portée, nom et empreinte", () => {
    new FileConnectorTrustRegistry(file).trust(figma);
    expect(JSON.parse(readFileSync(file, "utf8"))).toEqual({ version: 1, servers: [figma] });
  });
});
