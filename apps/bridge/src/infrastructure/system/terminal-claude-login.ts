import { spawn } from "node:child_process";
import { ClaudeLoginError, type ClaudeLogin } from "../../application/ports/claude-login";

export interface LoginCommand {
  command: string;
  args: string[];
}

/** Échappe un texte pour une chaîne AppleScript entre guillemets. */
const appleScriptString = (text: string): string =>
  `"${text.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;

/** Chaîne protégée pour un shell POSIX : entre guillemets simples, `'` devient `'\\''`. */
const shellQuote = (text: string): string => `'${text.replace(/'/g, "'\\''")}'`;

/**
 * Commandes (par ordre de préférence) qui ouvrent un terminal du système exécutant
 * `<binaire> /login`. Sous Linux, on essaie plusieurs émulateurs. Le site ne choisit rien : seul le
 * chemin du binaire, résolu par le bridge, entre dans ces commandes.
 */
export function buildLoginCommands(platform: string, binary: string): LoginCommand[] {
  if (platform === "darwin") {
    // Guillemets simples : le shell n'interprète ni `$`, ni les accents graves, ni `!`.
    const shellCommand = `${shellQuote(binary)} /login`;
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
    // Le binaire (une application console) est lancé directement, détaché : il ouvre sa propre
    // fenêtre. Pas de `cmd /c start` : cmd développerait les `%VAR%` du chemin.
    return [{ command: binary, args: ["/login"] }];
  }
  return [
    { command: "x-terminal-emulator", args: ["-e", binary, "/login"] },
    { command: "gnome-terminal", args: ["--", binary, "/login"] },
    { command: "konsole", args: ["-e", binary, "/login"] },
    { command: "xfce4-terminal", args: ["-x", binary, "/login"] },
    { command: "xterm", args: ["-e", binary, "/login"] },
  ];
}

export interface TerminalClaudeLoginOptions {
  platform: string;
  /** Chemin du binaire Claude, `null` s'il est introuvable. */
  resolveBinary: () => string | null;
  /** Lance une commande détachée ; vrai si elle a démarré. Absent : `spawnDetached`. */
  run?: (command: string, args: string[]) => Promise<boolean>;
}

/** Lance un programme sans shell, détaché et sans flux ; vrai dès qu'il a démarré. */
export function spawnDetached(command: string, args: string[]): Promise<boolean> {
  return new Promise<boolean>((resolve) => {
    try {
      const child = spawn(command, args, { detached: true, stdio: "ignore", windowsHide: false });
      child.once("error", () => resolve(false));
      child.once("spawn", () => {
        child.unref();
        resolve(true);
      });
    } catch {
      resolve(false);
    }
  });
}

/**
 * Adapter du port `ClaudeLogin` : ouvre un terminal système qui exécute `claude /login`. La
 * connexion se fait dans ce terminal (navigateur, code) : le bridge ne manipule jamais les
 * identifiants. Les erreurs ne portent ni chemin ni commande.
 */
export class TerminalClaudeLogin implements ClaudeLogin {
  constructor(private readonly options: TerminalClaudeLoginOptions) {}

  async start(): Promise<void> {
    const binary = this.options.resolveBinary();
    if (binary === null) throw new ClaudeLoginError("binary_not_found");
    for (const { command, args } of buildLoginCommands(this.options.platform, binary)) {
      if (await (this.options.run ?? spawnDetached)(command, args)) return;
    }
    throw new ClaudeLoginError("no_terminal");
  }
}
