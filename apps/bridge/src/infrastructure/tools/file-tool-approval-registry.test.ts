import { mkdtempSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { FileToolApprovalRegistry } from "./file-tool-approval-registry";

let root: string;
let file: string;
beforeEach(() => {
  root = realpathSync(mkdtempSync(path.join(tmpdir(), "os-reg-")));
  file = path.join(root, ".open-space", "approvals.json");
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

describe("FileToolApprovalRegistry", () => {
  it("vide au départ ; approve persiste (fichier 0600, dossier 0700) et se relit", () => {
    const registry = new FileToolApprovalRegistry(file);
    expect(registry.approvedFingerprint("slack")).toBeUndefined();
    registry.approve("slack", "abc");
    expect(statSync(file).mode & 0o777).toBe(0o600);
    expect(statSync(path.dirname(file)).mode & 0o777).toBe(0o700);
    expect(new FileToolApprovalRegistry(file).approvedFingerprint("slack")).toBe("abc");
  });

  it("une nouvelle empreinte remplace l'ancienne pour le même identifiant", () => {
    const registry = new FileToolApprovalRegistry(file);
    registry.approve("slack", "abc");
    registry.approve("slack", "def");
    expect(new FileToolApprovalRegistry(file).approvedFingerprint("slack")).toBe("def");
  });

  it("fichier corrompu ou entrées invalides : ignorés (rien n'est autorisé), sans lever", () => {
    registry_write(file, "{pas du json");
    expect(new FileToolApprovalRegistry(file).approvedFingerprint("slack")).toBeUndefined();
    registry_write(
      file,
      JSON.stringify({
        version: 1,
        tools: { slack: 12, "Mauvais Id": "abc", ok: "def", __proto__: "x" },
      }),
    );
    const registry = new FileToolApprovalRegistry(file);
    expect(registry.approvedFingerprint("slack")).toBeUndefined();
    expect(registry.approvedFingerprint("Mauvais Id")).toBeUndefined();
    expect(registry.approvedFingerprint("ok")).toBe("def");
    expect(registry.approvedFingerprint("__proto__")).toBeUndefined();
    expect(registry.approvedFingerprint("constructor")).toBeUndefined();
  });

  it("le fichier ne contient que des empreintes (jamais de commande ni de clé)", () => {
    const registry = new FileToolApprovalRegistry(file);
    registry.approve("slack", "abc");
    expect(JSON.parse(readFileSync(file, "utf8"))).toEqual({ version: 1, tools: { slack: "abc" } });
  });
});

function registry_write(target: string, content: string): void {
  new FileToolApprovalRegistry(target).approve("init", "x");
  writeFileSync(target, content);
}
