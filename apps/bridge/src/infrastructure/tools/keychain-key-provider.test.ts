import { describe, expect, it } from "vitest";
import { KeychainKeyProvider, type ExecFile } from "./keychain-key-provider";

const KEY = "ab".repeat(32);

interface Call {
  file: string;
  args: readonly string[];
  stdin?: string;
}

/** Faux `execFile` : file d'issues, une par appel. */
function fakeExec(outcomes: Array<{ stdout: string } | Error>): { exec: ExecFile; calls: Call[] } {
  const calls: Call[] = [];
  const exec: ExecFile = async (file, args, stdin) => {
    calls.push({ file, args, ...(stdin === undefined ? {} : { stdin }) });
    const outcome = outcomes.shift();
    if (outcome === undefined) throw new Error("appel inattendu");
    if (outcome instanceof Error) throw outcome;
    return outcome;
  };
  return { exec, calls };
}

describe("KeychainKeyProvider — macOS", () => {
  it("lit la clé existante dans le trousseau (security, sans shell)", async () => {
    const { exec, calls } = fakeExec([{ stdout: `${KEY}\n` }]);
    const key = await new KeychainKeyProvider("darwin", exec, () =>
      Buffer.alloc(32),
    ).getOrCreateKey();
    expect(key?.toString("hex")).toBe(KEY);
    expect(calls).toHaveLength(1);
    expect(calls[0]!.file).toBe("security");
    expect(calls[0]!.args).toEqual(
      expect.arrayContaining(["find-generic-password", "-s", "open-space", "-w"]),
    );
  });

  it("crée la clé (32 octets aléatoires) si elle n'existe pas", async () => {
    const { exec, calls } = fakeExec([new Error("introuvable"), { stdout: "" }]);
    const key = await new KeychainKeyProvider("darwin", exec, () =>
      Buffer.alloc(32, 7),
    ).getOrCreateKey();
    expect(key?.toString("hex")).toBe("07".repeat(32));
    expect(calls[1]!.args).toEqual(expect.arrayContaining(["add-generic-password"]));
  });
});

describe("KeychainKeyProvider — Linux (secret-tool)", () => {
  it("lit la clé existante", async () => {
    const { exec, calls } = fakeExec([{ stdout: KEY }]);
    const key = await new KeychainKeyProvider("linux", exec, () =>
      Buffer.alloc(32),
    ).getOrCreateKey();
    expect(key?.toString("hex")).toBe(KEY);
    expect(calls[0]!.file).toBe("secret-tool");
    expect(calls[0]!.args[0]).toBe("lookup");
  });

  it("crée la clé : le secret passe par l'entrée standard, jamais par les arguments", async () => {
    const { exec, calls } = fakeExec([{ stdout: "" }, { stdout: "" }]);
    const key = await new KeychainKeyProvider("linux", exec, () =>
      Buffer.alloc(32, 9),
    ).getOrCreateKey();
    expect(key?.toString("hex")).toBe("09".repeat(32));
    expect(calls[1]!.args[0]).toBe("store");
    expect(calls[1]!.stdin).toBe("09".repeat(32));
    expect(JSON.stringify(calls[1]!.args)).not.toContain("0909");
  });
});

describe("KeychainKeyProvider — indisponible", () => {
  it("secret-tool absent ou en échec à la création : null (jamais de levée)", async () => {
    const { exec } = fakeExec([new Error("ENOENT"), new Error("ENOENT")]);
    expect(
      await new KeychainKeyProvider("linux", exec, () => Buffer.alloc(32)).getOrCreateKey(),
    ).toBeNull();
  });

  it("clé du trousseau malformée : null (on n'écrase pas)", async () => {
    const { exec, calls } = fakeExec([{ stdout: "pas-hexa" }]);
    expect(
      await new KeychainKeyProvider("darwin", exec, () => Buffer.alloc(32)).getOrCreateKey(),
    ).toBeNull();
    expect(calls).toHaveLength(1);
  });

  it("plateforme sans trousseau géré : null, sans rien exécuter", async () => {
    const { exec, calls } = fakeExec([]);
    expect(
      await new KeychainKeyProvider("win32", exec, () => Buffer.alloc(32)).getOrCreateKey(),
    ).toBeNull();
    expect(calls).toHaveLength(0);
  });
});
