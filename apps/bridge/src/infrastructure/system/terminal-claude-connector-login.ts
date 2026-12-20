import { spawn } from "node:child_process";
import {
  ClaudeConnectorLoginError,
  type ClaudeConnectorLogin,
} from "../../application/ports/claude-connector-login";
import { isTerminalSafeConnectorName } from "../../domain/connectors/terminal-safe-name";
import { BINARY_ENV_VAR, type LoginCommand } from "./terminal-claude-login";

/** Variable qui porte le nom du connecteur jusqu'à PowerShell (jamais dans la ligne de commande). */
export const CONNECTOR_NAME_ENV_VAR = "OPEN_SPACE_CONNECTOR_NAME";

/** Échappe un texte pour une chaîne AppleScript entre guillemets. */
const appleScriptString = (text: string): string =>
  `"${text.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;

/** Chaîne protégée pour un shell POSIX : entre guillemets simples, `'` devient `'\\''`. */
const shellQuote = (text: string): string => `'${text.replace(/'/g, "'\\''")}'`;

/**
 * Commandes (par ordre de préférence) qui ouvrent un VRAI terminal exécutant
 * `<binaire> mcp login <nom>` (D6). Le nom vient de la configuration de l'utilisateur : l'appelant
 * l'a déjà restreint à `isTerminalSafeConnectorName` (lettres, chiffres, espace, `.`, `_`, `-`).
 * Windows : binaire et nom passent par l'environnement, jamais par la ligne interprétée ; `-Wait`
 * garde PowerShell vivant tant que le terminal est ouvert (sa sortie signale la fermeture).
 */
export function buildConnectorLoginCommands(
  platform: string,
  binary: string,
  name: string,
): LoginCommand[] {
  if (platform === "darwin") {
    const shellCommand = `${shellQuote(binary)} mcp login ${shellQuote(name)}`;
    return [
      {
        command: "osascript",
        args: [
          "-e",
          `tell application "Terminal" to do script ${appleScriptString(shellCommand)}`,
          "-e",
          'tell application "Terminal" to activate',
        ],
      },
    ];
  }
  if (platform === "win32") {
    // Le nom (espaces possibles) est entouré de guillemets doubles dans PowerShell : l'allowlist
    // exclut tout guillemet, `$` et accent grave.
    return [
      {
        command: "powershell.exe",
        args: [
          "-NoProfile",
          "-NonInteractive",
          "-Command",
          `Start-Process -FilePath $env:${BINARY_ENV_VAR} -ArgumentList 'mcp','login',('"' + $env:${CONNECTOR_NAME_ENV_VAR} + '"') -Wait`,
        ],
        env: { [BINARY_ENV_VAR]: binary, [CONNECTOR_NAME_ENV_VAR]: name },
      },
    ];
  }
  const login = [binary, "mcp", "login", name];
  return [
    { command: "x-terminal-emulator", args: ["-e", ...login] },
    { command: "gnome-terminal", args: ["--", ...login] },
    { command: "konsole", args: ["-e", ...login] },
    { command: "xfce4-terminal", args: ["-x", ...login] },
    { command: "xterm", args: ["-e", ...login] },
  ];
}

/** Résultat du lancement d'un terminal : démarré ou non, et sa fermeture quand elle est observable. */
export interface TerminalRunResult {
  started: boolean;
  closed?: Promise<void>;
}

export type TerminalRun = (
  command: string,
  args: string[],
  env?: Record<string, string>,
) => Promise<TerminalRunResult>;

/**
 * Lance un programme sans shell et sans flux, vrai dès qu'il a démarré ; `closed` se résout à sa
 * sortie. Sous Windows le PowerShell reste rattaché (il attend la fermeture de la console de
 * connexion) ; ailleurs le processus est détaché et sa sortie ne dit rien du terminal.
 */
export const spawnTerminal: TerminalRun = (command, args, env) => {
  const onWindows = process.platform === "win32";
  return new Promise<TerminalRunResult>((resolve) => {
    try {
      const child = spawn(command, args, {
        detached: !onWindows,
        stdio: "ignore",
        windowsHide: onWindows,
        ...(env ? { env: { ...process.env, ...env } } : {}),
      });
      const closed = new Promise<void>((done) => {
        child.once("exit", () => done());
        child.once("error", () => done());
      });
      child.once("error", () => resolve({ started: false }));
      child.once("spawn", () => {
        if (!onWindows) child.unref();
        resolve({ started: true, ...(onWindows ? { closed } : {}) });
      });
    } catch {
      resolve({ started: false });
    }
  });
};

export interface TerminalClaudeConnectorLoginOptions {
  platform: string;
  /** Chemin du binaire Claude, `null` s'il est introuvable. */
  resolveBinary: () => string | null;
  /** Lance une commande de terminal ; absent : `spawnTerminal`. */
  run?: TerminalRun;
}

/**
 * Adapter du port `ClaudeConnectorLogin` (D6) : ouvre un terminal système qui exécute
 * `claude mcp login <nom>`. La connexion se fait dans ce terminal (navigateur, code) : le bridge ne
 * manipule jamais les identifiants. Les erreurs ne portent ni chemin, ni nom, ni commande.
 */
export class TerminalClaudeConnectorLogin implements ClaudeConnectorLogin {
  constructor(private readonly options: TerminalClaudeConnectorLoginOptions) {}

  async start(name: string): Promise<{ closed?: Promise<void> }> {
    if (!isTerminalSafeConnectorName(name)) throw new ClaudeConnectorLoginError("failed");
    const binary = this.options.resolveBinary();
    if (binary === null) throw new ClaudeConnectorLoginError("binary_not_found");
    const run = this.options.run ?? spawnTerminal;
    for (const { command, args, env } of buildConnectorLoginCommands(
      this.options.platform,
      binary,
      name,
    )) {
      const result = await run(command, args, env);
      // Seul le terminal Windows (PowerShell `-Wait`) signale sa fermeture de façon fiable.
      if (result.started) {
        return this.options.platform === "win32" && result.closed !== undefined
          ? { closed: result.closed }
          : {};
      }
    }
    throw new ClaudeConnectorLoginError("no_terminal");
  }
}
