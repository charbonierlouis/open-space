import { buildLoginCommands, spawnDetached } from "open-space-bridge/claude-login";
import type { ClaudeLogin } from "../application/ports/claude-login";

// Les commandes (Terminal.app, PowerShell `Start-Process` sous Windows, émulateurs Linux) et le
// lanceur sont ceux du bridge (#218) : une seule logique de lancement pour le site et la coque.
export { buildLoginCommands, type LoginCommand } from "open-space-bridge/claude-login";

export interface TerminalClaudeLoginOptions {
  platform: string;
  /** Chemin du binaire Claude embarqué (livré avec le SDK), `null` s'il est introuvable. */
  resolveBinary: () => string | null;
  /** Lance une commande détachée ; vrai si elle a démarré. Absent : le lanceur du bridge. */
  run?: (command: string, args: string[], env?: Record<string, string>) => Promise<boolean>;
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
    const run = this.options.run ?? spawnDetached;
    for (const { command, args, env } of buildLoginCommands(this.options.platform, binary)) {
      if (await run(command, args, env)) return;
    }
    throw new Error(`Aucun terminal n'a pu être ouvert. Lancez à la main : ${binary} /login`);
  }
}
