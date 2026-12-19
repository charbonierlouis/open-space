import { toClaudeSignIn, type ClaudeSignIn } from "../domain/claude-sign-in";
import type { BridgeChannel } from "./bridge-channel";
import type { Scheduler } from "./ports";

/** Tant que Claude n'est pas connecté sur l'ordinateur, l'état est redemandé à ce rythme (#163). */
export const CLAUDE_RECHECK_MS = 60_000;

/** Fins en échec dont la raison `not_signed_in` dit que Claude n'est pas connecté (#216). */
const FAILURE_TYPES: ReadonlySet<string> = new Set([
  "task.failed",
  "ceo.failed",
  "ceo.chat_failed",
]);

/**
 * Suit la connexion de Claude sur l'ordinateur relié (#163) : `claude.check` à la liaison, puis
 * toutes les 60 s tant que la réponse est `signed_out`, pour voir la reconnexion sans recharger.
 * Une déconnexion du bridge rend l'état `unknown` (rien à afficher) et arrête les demandes.
 */
export class WatchClaudeSignIn {
  constructor(
    private readonly channel: BridgeChannel,
    private readonly scheduler: Scheduler,
  ) {}

  /** Démarre le suivi (à appeler une fois l'ordinateur relié) ; renvoie l'arrêt. */
  start(listener: (signIn: ClaudeSignIn) => void): () => void {
    let cancelRecheck = () => {};
    const check = () => void this.channel.post({ type: "claude.check" });
    const unsubscribe = this.channel.subscribe((signal) => {
      if (signal.type === "unlinked") {
        cancelRecheck();
        return listener("unknown");
      }
      // Un message rejoué est ancien (session précédente) : jamais un contrôle frais.
      if (signal.replayed) return;
      // Un échec `not_signed_in` (tâche, décision, discussion du CEO) prouve que Claude n'est pas
      // connecté, même si le dernier contrôle disait le contraire (#216) : on le redemande ensuite.
      if (FAILURE_TYPES.has(signal.message.type) && signal.message.reason === "not_signed_in") {
        cancelRecheck();
        cancelRecheck = this.scheduler.schedule(CLAUDE_RECHECK_MS, check);
        return listener("signed_out");
      }
      if (signal.message.type !== "claude.checked") return;
      const signIn = toClaudeSignIn(signal.message.signIn);
      cancelRecheck();
      if (signIn === "signed_out")
        cancelRecheck = this.scheduler.schedule(CLAUDE_RECHECK_MS, check);
      listener(signIn);
    });
    check();
    return () => {
      cancelRecheck();
      unsubscribe();
    };
  }
}
