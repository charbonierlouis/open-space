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
  /** Clé de 32 octets ; `null` si aucun trousseau n'est utilisable (jamais de levée). */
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
 * libsecret). Créée au premier usage. Ailleurs, ou sans l'outil : `null` (le coffre se rabat sur un
 * fichier 0600 seul, avec avertissement).
 *
 * Limite assumée (macOS) : `security add-generic-password` reçoit la clé en argument, brièvement
 * lisible par les autres processus du même utilisateur — qui peuvent de toute façon lire le coffre.
 */
export class KeychainKeyProvider implements KeyProvider {
  constructor(
    private readonly platform: NodeJS.Platform = process.platform,
    private readonly exec: ExecFile = execFileWithoutShell,
    private readonly random: (size: number) => Buffer = randomBytes,
  ) {}

  async getOrCreateKey(): Promise<Buffer | null> {
    if (this.platform !== "darwin" && this.platform !== "linux") return null;
    const existing = await this.lookup();
    if (existing === "malformed") return null;
    if (existing !== undefined) return existing;
    return this.create();
  }

  private async lookup(): Promise<Buffer | "malformed" | undefined> {
    const command =
      this.platform === "darwin"
        ? { file: "security", args: ["find-generic-password", "-s", SERVICE, "-a", ACCOUNT, "-w"] }
        : { file: "secret-tool", args: ["lookup", "service", SERVICE, "account", ACCOUNT] };
    let stdout: string;
    try {
      ({ stdout } = await this.exec(command.file, command.args));
    } catch {
      return undefined;
    }
    const hex = stdout.trim();
    if (hex === "") return undefined;
    return KEY_HEX.test(hex) ? Buffer.from(hex, "hex") : "malformed";
  }

  private async create(): Promise<Buffer | null> {
    const key = this.random(32);
    const hex = key.toString("hex");
    try {
      if (this.platform === "darwin") {
        await this.exec("security", [
          "add-generic-password",
          "-U",
          "-s",
          SERVICE,
          "-a",
          ACCOUNT,
          "-w",
          hex,
        ]);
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
