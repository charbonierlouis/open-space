import type { ClaudeLogin } from "../application/ports/claude-login";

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
 * `<binaire embarqué> /login`. Sous Linux, on essaie plusieurs émulateurs.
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
  /** Chemin du binaire Claude embarqué (livré avec le SDK), `null` s'il est introuvable. */
  resolveBinary: () => string | null;
  /** Lance une commande détachée ; vrai si elle a démarré. */
  run: (command: string, args: string[]) => Promise<boolean>;
}

/**
 * Adapter du port `ClaudeLogin` : ouvre un terminal système qui exécute `claude /login` avec le
 * binaire embarqué. La connexion se fait dans ce terminal (navigateur, code) : la coque ne manipule
 * jamais les identifiants.
 */
export class TerminalClaudeLogin implements ClaudeLogin {
  constructor(private readonly options: TerminalClaudeLoginOptions) {}

  async start(): Promise<void> {
    const binary = this.options.resolveBinary();
    if (binary === null) {
      throw new Error("Le binaire Claude embarqué est introuvable : impossible de se reconnecter.");
    }
    for (const { command, args } of buildLoginCommands(this.options.platform, binary)) {
      if (await this.options.run(command, args)) return;
    }
    throw new Error(`Aucun terminal n'a pu être ouvert. Lancez à la main : ${binary} /login`);
  }
}
