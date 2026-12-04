import { execFile } from "node:child_process";
import { randomBytes } from "node:crypto";

/**
 * Exécute un programme SANS shell (`execFile`) ; `stdin` est écrit sur l'entrée standard (un secret
 * y passe plutôt que dans les arguments, visibles de tous les processus de la machine).
 */
export type ExecFile = (
  file: string,
  args: readonly string[],
  stdin?: string,
) => Promise<{ stdout: string }>;

/** Source de la clé de chiffrement du coffre (trousseau du système). */
export interface KeyProvider {
  /** Clé existante (32 octets) ; `null` si introuvable ou si le trousseau est inutilisable. Jamais de création. */
  getKey(): Promise<Buffer | null>;
  /**
   * Clé existante, ou créée UNIQUEMENT si le trousseau confirme qu'elle n'existe pas (jamais après
   * une panne : verrouillé, délai, D-Bus). `null` si aucun trousseau n'est utilisable.
   */
  getOrCreateKey(): Promise<Buffer | null>;
}

const SERVICE = "open-space";
const ACCOUNT = "credentials-key";
const EXEC_TIMEOUT_MS = 10_000;
const KEY_HEX = /^[0-9a-f]{64}$/;

export const execFileWithoutShell: ExecFile = (file, args, stdin) =>
  new Promise((resolve, reject) => {
    const child = execFile(
      file,
      [...args],
      { timeout: EXEC_TIMEOUT_MS, maxBuffer: 64 * 1024, shell: false },
      (error, stdout) => (error ? reject(error) : resolve({ stdout })),
    );
    child.stdin?.on("error", () => {});
    child.stdin?.end(stdin ?? "");
  });

/**
 * Clé du coffre rangée dans le trousseau du système : `security` (macOS) ou `secret-tool` (Linux,
 * libsecret). Créée au premier usage, et seulement si le trousseau répond « introuvable » (macOS :
 * code 44 ; Linux : code 1). Toute autre erreur (verrouillé, délai, D-Bus) ne crée rien : écraser la
 * clé rendrait le coffre illisible. Ailleurs, ou sans l'outil : `null` (le coffre se rabat sur un
 * fichier 0600 seul, avec avertissement).
 *
 * macOS : la clé est écrite sur l'entrée standard de `security -i` (jamais en argument, visible des
 * autres processus). Linux : entrée standard de `secret-tool store`.
 */
export class KeychainKeyProvider implements KeyProvider {
  constructor(
    private readonly platform: NodeJS.Platform = process.platform,
    private readonly exec: ExecFile = execFileWithoutShell,
    private readonly random: (size: number) => Buffer = randomBytes,
  ) {}

  async getKey(): Promise<Buffer | null> {
    if (!this.supported()) return null;
    const found = await this.lookup();
    return found.state === "found" ? found.key : null;
  }

  async getOrCreateKey(): Promise<Buffer | null> {
    if (!this.supported()) return null;
    const found = await this.lookup();
    if (found.state === "found") return found.key;
    if (found.state === "unavailable") return null;
    return this.create();
  }

  private supported(): boolean {
    return this.platform === "darwin" || this.platform === "linux";
  }

  /** Code de sortie de « introuvable » : `security` 44 (item not found), `secret-tool lookup` 1. */
  private get notFoundCode(): number {
    return this.platform === "darwin" ? 44 : 1;
  }

  private async lookup(): Promise<Lookup> {
    const command =
      this.platform === "darwin"
        ? { file: "security", args: ["find-generic-password", "-s", SERVICE, "-a", ACCOUNT, "-w"] }
        : { file: "secret-tool", args: ["lookup", "service", SERVICE, "account", ACCOUNT] };
    let stdout: string;
    try {
      ({ stdout } = await this.exec(command.file, command.args));
    } catch (err) {
      const code = (err as { code?: unknown } | null)?.code;
      return code === this.notFoundCode ? { state: "missing" } : { state: "unavailable" };
    }
    const hex = stdout.trim();
    if (hex === "") return { state: "missing" };
    return KEY_HEX.test(hex)
      ? { state: "found", key: Buffer.from(hex, "hex") }
      : { state: "unavailable" };
  }

  private async create(): Promise<Buffer | null> {
    const key = this.random(32);
    const hex = key.toString("hex");
    try {
      if (this.platform === "darwin") {
        await this.exec(
          "security",
          ["-i"],
          `add-generic-password -U -s ${SERVICE} -a ${ACCOUNT} -w ${hex}\n`,
        );
      } else {
        await this.exec(
          "secret-tool",
          ["store", "--label=Open Space bridge", "service", SERVICE, "account", ACCOUNT],
          hex,
        );
      }
    } catch {
      return null;
    }
    return key;
  }
}

type Lookup = { state: "found"; key: Buffer } | { state: "missing" } | { state: "unavailable" };
