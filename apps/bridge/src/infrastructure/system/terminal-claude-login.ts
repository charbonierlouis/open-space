import { spawn } from "node:child_process";
import { ClaudeLoginError, type ClaudeLogin } from "../../application/ports/claude-login";

export interface LoginCommand {
  command: string;
  args: string[];
  /** Variables ajoutées à l'environnement du programme lancé (le chemin du binaire y passe). */
  env?: Record<string, string>;
}

/** Variable qui porte le chemin du binaire jusqu'à PowerShell (jamais dans la ligne de commande). */
export const BINARY_ENV_VAR = "OPEN_SPACE_CLAUDE_BINARY";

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
    // Un processus détaché direct n'a pas de console (stdin/stdout sur NUL) : l'interface de
    // `/login` ne peut pas s'y afficher. `Start-Process` crée une vraie fenêtre de console. Le
    // chemin passe par l'environnement : aucune interpolation dans une ligne de commande (ni
    // `cmd`, qui développerait les `%VAR%`, ni PowerShell, qui interpréterait `$` et les accents).
    return [
      {
        command: "powershell.exe",
        args: [
          "-NoProfile",
          "-NonInteractive",
          "-Command",
          `Start-Process -FilePath $env:${BINARY_ENV_VAR} -ArgumentList '/login'`,
        ],
        env: { [BINARY_ENV_VAR]: binary },
      },
    ];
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
  run?: (command: string, args: string[], env?: Record<string, string>) => Promise<boolean>;
}

/** Lance un programme sans shell, détaché et sans flux ; vrai dès qu'il a démarré. */
export function spawnDetached(
  command: string,
  args: string[],
  env?: Record<string, string>,
): Promise<boolean> {
  const onWindows = process.platform === "win32";
  return new Promise<boolean>((resolve) => {
    try {
      const child = spawn(command, args, {
        // Windows : un PowerShell détaché n'a pas de console et se termine sans rien faire. On le
        // lance donc rattaché (il est éphémère) et masqué ; la fenêtre de `/login` est celle que
        // `Start-Process` crée, indépendante de la sienne.
        detached: !onWindows,
        stdio: "ignore",
        windowsHide: onWindows,
        ...(env ? { env: { ...process.env, ...env } } : {}),
      });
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
    for (const { command, args, env } of buildLoginCommands(this.options.platform, binary)) {
      if (await (this.options.run ?? spawnDetached)(command, args, env)) return;
    }
    throw new ClaudeLoginError("no_terminal");
  }
}
