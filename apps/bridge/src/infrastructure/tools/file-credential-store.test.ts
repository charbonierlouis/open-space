import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Credential } from "../../domain/tools/credential";
import { FileCredentialStore } from "./file-credential-store";

const SECRET = "SUPER-SECRET-VALUE-123";
const CRED: Credential = { kind: "headers", headers: { Authorization: `Bearer ${SECRET}` } };
const KEY = Buffer.alloc(32, 5);

let root: string;
let file: string;
beforeEach(() => {
  root = realpathSync(mkdtempSync(path.join(tmpdir(), "os-cred-")));
  file = path.join(root, ".open-space", "credentials.json");
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

const open = (key: Buffer | null, warnings: string[] = [], calls: string[] = []) =>
  FileCredentialStore.open({
    file,
    keyProvider: {
      getKey: async () => {
        calls.push("getKey");
        return key;
      },
      getOrCreateKey: async () => {
        calls.push("getOrCreateKey");
        return key;
      },
    },
    warn: (m) => warnings.push(m),
  });
const mode = (p: string) => statSync(p).mode & 0o777;

describe("FileCredentialStore — chiffré par la clé du trousseau", () => {
  it("set/get/delete ; fichier 0600 dans un dossier 0700, contenu chiffré (aucun secret en clair)", async () => {
    const store = await open(KEY);
    store.set("slack@abc", CRED);
    expect(store.get("slack@abc")).toEqual(CRED);
    expect(mode(file)).toBe(0o600);
    expect(mode(path.dirname(file))).toBe(0o700);
    const raw = readFileSync(file, "utf8");
    expect(raw).not.toContain(SECRET);
    expect(raw).not.toContain("slack");
    store.delete("slack@abc");
    expect(store.get("slack@abc")).toBeUndefined();
  });

  it("se relit avec la même clé ; une autre clé ou un fichier altéré ne déchiffre pas", async () => {
    (await open(KEY)).set("slack@abc", CRED);
    expect((await open(KEY)).get("slack@abc")).toEqual(CRED);

    const warnings: string[] = [];
    const wrongKey = await open(Buffer.alloc(32, 6), warnings);
    expect(wrongKey.get("slack@abc")).toBeUndefined();
    expect(warnings.join(" ")).toMatch(/illisible/i);
    expect(() => wrongKey.set("x@y", CRED)).toThrow(/illisible/i);
  });

  it("aucun avertissement quand le trousseau est disponible", async () => {
    const warnings: string[] = [];
    await open(KEY, warnings);
    expect(warnings).toEqual([]);
  });
});

describe("FileCredentialStore — sans trousseau", () => {
  it("avertit au démarrage et stocke en 0600 seulement", async () => {
    const warnings: string[] = [];
    const store = await open(null, warnings);
    expect(warnings.join(" ")).toMatch(/trousseau.*indisponible/i);
    expect(warnings.join(" ")).toContain(file);
    store.set("slack@abc", CRED);
    expect(mode(file)).toBe(0o600);
    expect((await open(null)).get("slack@abc")).toEqual(CRED);
  });

  it("migre un coffre en clair vers le chiffré quand la clé devient disponible", async () => {
    (await open(null)).set("slack@abc", CRED);
    const store = await open(KEY);
    expect(store.get("slack@abc")).toEqual(CRED);
    expect(readFileSync(file, "utf8")).not.toContain(SECRET);
  });

  it("un coffre chiffré sans clé disponible n'est pas écrasé", async () => {
    (await open(KEY)).set("slack@abc", CRED);
    const before = readFileSync(file, "utf8");
    const store = await open(null);
    expect(store.get("slack@abc")).toBeUndefined();
    expect(() => store.set("autre@x", CRED)).toThrow();
    expect(readFileSync(file, "utf8")).toBe(before);
  });
});

describe("FileCredentialStore — robustesse", () => {
  it("fichier corrompu ou entrées invalides : coffre vide, sans lever", async () => {
    await open(null).then((s) => s.set("a@b", CRED));
    writeFileSync(file, "{pas du json");
    expect((await open(null)).get("a@b")).toBeUndefined();
    writeFileSync(
      file,
      JSON.stringify({
        version: 1,
        encryption: "none",
        entries: {
          ok: CRED,
          mauvais: { kind: "headers", headers: { a: 1 } },
          autre: { kind: "x" },
        },
      }),
    );
    const store = await open(null);
    expect(store.get("ok")).toEqual(CRED);
    expect(store.get("mauvais")).toBeUndefined();
    expect(store.get("autre")).toBeUndefined();
    expect(store.get("constructor")).toBeUndefined();
  });

  it("l'échec d'écriture ne laisse pas de valeur en mémoire et n'expose pas le secret dans l'erreur", async () => {
    const store = await open(null);
    // Le fichier visé est un dossier : l'écriture échoue.
    rmSync(path.dirname(file), { recursive: true, force: true });
    writeFileSync(path.dirname(file), "je suis un fichier, pas un dossier");
    let message = "";
    try {
      store.set("a@b", CRED);
    } catch (err) {
      message = String(err instanceof Error ? err.message : err);
    }
    expect(message).not.toBe("");
    expect(message).not.toContain(SECRET);
    expect(store.get("a@b")).toBeUndefined();
  });
});

describe("FileCredentialStore — jamais de nouvelle clé pour un coffre chiffré existant", () => {
  it("sans fichier : la clé est créée au besoin", async () => {
    const calls: string[] = [];
    await open(KEY, [], calls);
    expect(calls).toEqual(["getOrCreateKey"]);
  });

  it("coffre chiffré existant : la clé est seulement lue, jamais créée", async () => {
    (await open(KEY)).set("slack@abc", CRED);
    const calls: string[] = [];
    await open(KEY, [], calls);
    expect(calls).toEqual(["getKey"]);
  });

  it("coffre en clair existant : la clé peut être créée (migration)", async () => {
    (await open(null)).set("slack@abc", CRED);
    const calls: string[] = [];
    await open(KEY, [], calls);
    expect(calls).toEqual(["getOrCreateKey"]);
  });

  it("charge utile trop courte (moins de 28 octets) : refusée, coffre verrouillé", async () => {
    (await open(KEY)).set("slack@abc", CRED);
    const data = JSON.parse(readFileSync(file, "utf8")) as { payload: string };
    data.payload = Buffer.alloc(27, 1).toString("base64");
    writeFileSync(file, JSON.stringify(data));
    const warnings: string[] = [];
    const store = await open(KEY, warnings);
    expect(store.get("slack@abc")).toBeUndefined();
    expect(() => store.set("x@y", CRED)).toThrow(/illisible/i);
  });
});

describe("FileCredentialStore : identifiant oauth (#191)", () => {
  const OAUTH: Credential = {
    kind: "oauth",
    accessToken: "AT-SECRET-1",
    refreshToken: "RT-SECRET-1",
    expiresAt: 1_700_000_000_000,
    scope: "read",
    resource: "https://mcp.example/mcp",
    authorizationServer: {
      issuer: "https://auth.example",
      tokenEndpoint: "https://auth.example/token",
    },
    client: {
      clientId: "client-1",
      clientSecret: "CS-SECRET",
      clientSecretExpiresAt: 1_800_000_000_000,
    },
  };

  it("rangé chiffré comme les autres types : aucun jeton en clair, relu à l'identique", async () => {
    const store = await open(KEY);
    store.set("slack@abc", OAUTH);
    const raw = readFileSync(file, "utf8");
    for (const secret of ["AT-SECRET-1", "RT-SECRET-1", "CS-SECRET", "client-1"]) {
      expect(raw).not.toContain(secret);
    }
    expect((await open(KEY)).get("slack@abc")).toEqual(OAUTH);
  });

  it("sans trousseau : relu aussi (0600, en clair, avec avertissement)", async () => {
    const warnings: string[] = [];
    const store = await open(null, warnings);
    store.set("slack@abc", OAUTH);
    expect(warnings).toHaveLength(1);
    expect((await open(null)).get("slack@abc")).toEqual(OAUTH);
  });

  it("champs facultatifs absents : acceptés", async () => {
    const minimal: Credential = {
      kind: "oauth",
      accessToken: "AT",
      resource: "https://mcp.example/mcp",
      authorizationServer: { issuer: "https://a.example", tokenEndpoint: "https://a.example/t" },
      client: { clientId: "c" },
    };
    const store = await open(KEY);
    store.set("k", minimal);
    expect((await open(KEY)).get("k")).toEqual(minimal);
  });

  it.each([
    { kind: "oauth" },
    { kind: "oauth", accessToken: "" },
    { kind: "oauth", accessToken: 3 },
    { ...OAUTH, resource: undefined },
    { ...OAUTH, authorizationServer: { issuer: "x" } },
    { ...OAUTH, client: {} },
    { ...OAUTH, expiresAt: "demain" },
    { ...OAUTH, refreshToken: 7 },
  ])("entrée oauth mal formée %#: ignorée au chargement", async (bad) => {
    // Coffre en clair écrit à la main (sans trousseau) : le format est validé à la lecture.
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(
      file,
      JSON.stringify({ version: 1, encryption: "none", entries: { bad, good: CRED } }),
    );
    const store = await open(null);
    expect(store.get("bad")).toBeUndefined();
    expect(store.get("good")).toEqual(CRED);
  });
});
