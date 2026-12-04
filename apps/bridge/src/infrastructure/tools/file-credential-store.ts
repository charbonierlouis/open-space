import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import type { CredentialStore } from "../../application/ports/credential-store";
import type { Credential } from "../../domain/tools/credential";
import type { KeyProvider } from "./keychain-key-provider";
import { writePrivateFile } from "./private-files";

const ALGORITHM = "aes-256-gcm";
const ASSOCIATED_DATA = Buffer.from("open-space/credentials/v1");
const IV_LENGTH = 12;
const TAG_LENGTH = 16;

export interface FileCredentialStoreOptions {
  /** `~/.open-space/credentials.json` (0600, dossier 0700). */
  file: string;
  keyProvider: KeyProvider;
  /** Avertissement affiché au démarrage (terminal) : jamais de secret dedans. */
  warn: (message: string) => void;
}

function isStringRecord(value: unknown): value is Record<string, string> {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value) &&
    Object.values(value).every((entry) => typeof entry === "string")
  );
}

function parseCredential(value: unknown): Credential | undefined {
  if (typeof value !== "object" || value === null) return undefined;
  const { kind, headers, env } = value as Record<string, unknown>;
  if (kind === "headers" && isStringRecord(headers)) return { kind, headers: { ...headers } };
  if (kind === "env" && isStringRecord(env)) return { kind, env: { ...env } };
  return undefined;
}

function parseEntries(value: unknown): Map<string, Credential> {
  const entries = new Map<string, Credential>();
  if (typeof value !== "object" || value === null || Array.isArray(value)) return entries;
  for (const [key, raw] of Object.entries(value)) {
    const credential = parseCredential(raw);
    if (credential) entries.set(key, credential);
  }
  return entries;
}

/** Le fichier existe et n'est pas un coffre en clair lisible : sa clé existe déjà (ou doit exister). */
function mustReuseKey(file: string): boolean {
  if (!existsSync(file)) return false;
  try {
    const data = JSON.parse(readFileSync(file, "utf8")) as { encryption?: unknown } | null;
    return data?.encryption === ALGORITHM;
  } catch {
    return true;
  }
}

/**
 * Coffre des identifiants : un fichier 0600 (dossier 0700), chiffré en AES-256-GCM par une clé du
 * trousseau du système quand il existe ; sinon 0600 seul, avec avertissement au démarrage.
 * Chargé en mémoire à l'ouverture (port synchrone). Un coffre chiffré qu'on ne peut pas lire n'est
 * jamais écrasé. Aucun message d'erreur ne reprend de valeur du coffre.
 */
export class FileCredentialStore implements CredentialStore {
  private entries = new Map<string, Credential>();
  /** Raison pour laquelle un coffre existant n'a pas pu être lu : toute écriture est alors refusée. */
  private locked: string | undefined;

  private constructor(
    private readonly file: string,
    private readonly key: Buffer | null,
    private readonly warn: (message: string) => void,
  ) {}

  static async open(options: FileCredentialStoreOptions): Promise<FileCredentialStore> {
    // Un coffre déjà chiffré (ou illisible) ne reçoit JAMAIS de nouvelle clé : en créer une écraserait
    // celle du trousseau et rendrait le coffre définitivement illisible.
    const provider = options.keyProvider;
    const key = await (
      mustReuseKey(options.file) ? provider.getKey() : provider.getOrCreateKey()
    ).catch(() => null);
    const store = new FileCredentialStore(options.file, key, options.warn);
    if (key === null) {
      options.warn(
        `Trousseau du système indisponible : les identifiants des outils sont rangés en clair (droits 0600) dans ${options.file}.`,
      );
    }
    store.load();
    return store;
  }

  get(key: string): Credential | undefined {
    return this.entries.get(key);
  }

  set(key: string, credential: Credential): void {
    this.mutate(() => this.entries.set(key, credential));
  }

  delete(key: string): void {
    if (!this.entries.has(key)) return;
    this.mutate(() => this.entries.delete(key));
  }

  private mutate(change: () => void): void {
    if (this.locked !== undefined) throw new Error(this.locked);
    const before = new Map(this.entries);
    change();
    try {
      this.save();
    } catch (err) {
      this.entries = before;
      const code = (err as { code?: unknown } | null)?.code;
      throw new Error(
        `coffre des identifiants : écriture impossible${typeof code === "string" ? ` (${code})` : ""}`,
      );
    }
  }

  private load(): void {
    let raw: string;
    try {
      raw = readFileSync(this.file, "utf8");
    } catch {
      return;
    }
    let data: Record<string, unknown>;
    try {
      data = JSON.parse(raw) as Record<string, unknown>;
    } catch {
      // Fichier corrompu : jamais écrasé en silence, mais rien n'en est lu.
      this.lock("coffre des identifiants illisible (fichier corrompu)");
      return;
    }
    if (data.encryption === ALGORITHM) {
      if (this.key === null || typeof data.payload !== "string") {
        this.lock("coffre des identifiants illisible (clé du trousseau indisponible)");
        return;
      }
      try {
        this.entries = parseEntries(JSON.parse(this.decrypt(this.key, data.payload)));
      } catch {
        this.lock("coffre des identifiants illisible (clé différente ou fichier altéré)");
      }
      return;
    }
    this.entries = parseEntries(data.entries);
    // Coffre en clair et clé désormais disponible : il passe au chiffré.
    if (this.key !== null && this.entries.size > 0) {
      try {
        this.save();
      } catch {
        // Réessayé à la prochaine écriture.
      }
    }
  }

  private lock(reason: string): void {
    this.locked = reason;
    this.warn(`${reason} : les identifiants enregistrés ne sont pas utilisés (${this.file}).`);
  }

  private save(): void {
    const entries = Object.fromEntries(this.entries);
    const content =
      this.key === null
        ? { version: 1, encryption: "none", entries }
        : {
            version: 1,
            encryption: ALGORITHM,
            payload: this.encrypt(this.key, JSON.stringify(entries)),
          };
    writePrivateFile(this.file, `${JSON.stringify(content)}\n`);
  }

  private encrypt(key: Buffer, plain: string): string {
    const iv = randomBytes(IV_LENGTH);
    const cipher = createCipheriv(ALGORITHM, key, iv);
    cipher.setAAD(ASSOCIATED_DATA);
    const body = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
    return Buffer.concat([iv, cipher.getAuthTag(), body]).toString("base64");
  }

  private decrypt(key: Buffer, payload: string): string {
    const bytes = Buffer.from(payload, "base64");
    if (bytes.length < IV_LENGTH + TAG_LENGTH) throw new Error("charge utile trop courte");
    const decipher = createDecipheriv(ALGORITHM, key, bytes.subarray(0, IV_LENGTH), {
      authTagLength: TAG_LENGTH,
    });
    decipher.setAAD(ASSOCIATED_DATA);
    decipher.setAuthTag(bytes.subarray(IV_LENGTH, IV_LENGTH + TAG_LENGTH));
    return Buffer.concat([
      decipher.update(bytes.subarray(IV_LENGTH + TAG_LENGTH)),
      decipher.final(),
    ]).toString("utf8");
  }
}
