// Hôte du bridge : tourne dans le processus utilitaire d'Electron. Réutilise la racine de composition
// du bridge (`startEmbeddedBridge`) ; aucune logique métier ici, seulement le relais vers la coque.
import type {
  EmbeddedBridgeOptions,
  Logger,
  PairingCodeDisplay,
  StartedBridge,
} from "open-space-bridge/embedded";
import { errorMessage } from "../../application/error-message";
import { parseShellToHostMessage } from "../../infrastructure/host-messages";
import type { HostChannel } from "./host-channel";
import { ShellLocalConsent, type ShellLocalConsentOptions } from "./shell-local-consent";

export type StartBridge = (options: EmbeddedBridgeOptions) => Promise<StartedBridge>;

export interface BridgeHostDeps {
  start: StartBridge;
  /** Termine le processus (après l'envoi du dernier message). */
  exit: (code: number) => void;
  /** Réglages de l'accord local (le délai, pour les tests). */
  consent?: ShellLocalConsentOptions;
}

/**
 * Démarre le bridge et relaie ses événements à la coque. Sur demande d'arrêt (ou si la coque
 * disparaît), ferme proprement le serveur, comme Ctrl+C dans le CLI : sessions d'agents interrompues,
 * connexions coupées, puis sortie. Une demande reçue pendant le démarrage est honorée ensuite.
 */
export async function runBridgeHost(channel: HostChannel, deps: BridgeHostDeps): Promise<void> {
  let started: StartedBridge | undefined;
  let stopRequested = false;
  let closing = false;

  const fail = async (error: unknown): Promise<void> => {
    await channel.send({ type: "failed", message: errorMessage(error) });
    deps.exit(1);
  };

  const stop = async (): Promise<void> => {
    stopRequested = true;
    if (!started || closing) return;
    closing = true;
    try {
      await started.server.close();
    } catch (error) {
      await fail(error);
      return;
    }
    await channel.send({ type: "stopped" });
    deps.exit(0);
  };

  // Code de lien (#80) : rendu à la coque seulement, jamais au journal. Refusé (`null`) tant que le
  // bridge n'est pas prêt, pendant l'arrêt ou si l'émission échoue.
  const issueLinkCode = (requestId: number): void => {
    const refuse = (lockedUntil: number | null) =>
      void channel.send({ type: "link-code-refused", requestId, lockedUntil });
    if (!started || closing) return refuse(null);
    try {
      const issued = started.issueLinkCode();
      if ("code" in issued) {
        void channel.send({
          type: "link-code",
          requestId,
          code: issued.code,
          expiresAt: issued.expiresAt,
        });
      } else {
        refuse(issued.lockedUntil);
      }
    } catch {
      refuse(null);
    }
  };

  // Accord local (#156) : la demande part à la coque, la réponse revient par le canal.
  const consent = new ShellLocalConsent((message) => void channel.send(message), deps.consent);

  channel.onMessage((raw) => {
    const message = parseShellToHostMessage(raw);
    if (message?.type === "stop") void stop();
    else if (message?.type === "issue-link-code") issueLinkCode(message.requestId);
    else if (message?.type === "consent-response") {
      consent.handleResponse(message.requestId, message.decision);
    }
  });
  channel.onClose(() => void stop());

  const logger: Logger = {
    info: (line) => void channel.send({ type: "log", level: "info", line }),
    error: (message, cause) =>
      void channel.send({
        type: "log",
        level: "error",
        line: cause === undefined ? message : `${message} : ${errorMessage(cause)}`,
      }),
  };
  // Le code d'appairage va à la coque (menu), jamais au journal.
  const pairingDisplay: PairingCodeDisplay = {
    show: ({ code, expiresAt }) => void channel.send({ type: "pairing-code", code, expiresAt }),
    showLocked: (until) => void channel.send({ type: "pairing-locked", until }),
  };

  try {
    started = await deps.start({
      logger,
      pairingDisplay,
      tools: { consent },
      onListening: (server) =>
        void channel.send({ type: "listening", host: server.host, port: server.port }),
      onLinkedConnectionsChange: (count) => void channel.send({ type: "linked-pages", count }),
      onAuthenticationExpired: () => void channel.send({ type: "claude-session-expired" }),
    });
  } catch (error) {
    await fail(error);
    return;
  }
  if (stopRequested) await stop();
}
