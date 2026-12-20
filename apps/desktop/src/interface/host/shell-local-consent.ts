import type { LinkDecision, LinkPrompt, LocalConsent } from "open-space-bridge/consent";
import type { BridgeHostMessage } from "../../application/ports/bridge-host-message";
import type { ConsentAnswer } from "../../application/ports/consent-presenter";

/** Délai sans réponse avant abandon (refus) : identique à celui du terminal. */
export const DEFAULT_CONSENT_TIMEOUT_MS = 120_000;

/**
 * Délai réglable par `OPEN_SPACE_CONSENT_TIMEOUT_MS` (tests d'intégration) : un entier de 1 ms à
 * 120 s ; toute autre valeur est ignorée (délai par défaut). Raccourcir ne fait que refuser plus vite.
 */
export function consentTimeoutFrom(raw: string | undefined): number {
  const value = raw === undefined || raw.trim() === "" ? Number.NaN : Number(raw);
  return Number.isInteger(value) && value > 0 && value <= DEFAULT_CONSENT_TIMEOUT_MS
    ? value
    : DEFAULT_CONSENT_TIMEOUT_MS;
}

export interface ShellLocalConsentOptions {
  /** Délai sans réponse ; 120 s par défaut (réglable pour les tests). */
  timeoutMs?: number;
}

interface Open {
  requestId: number;
  collects: LinkPrompt["collects"];
  storedCredential: boolean;
  settle: (decision: LinkDecision) => void;
}

const REFUSED: LinkDecision = { approved: false };

/**
 * Accord local du bridge hébergé (#156) : la demande part vers la coque (`consent-request`), qui
 * l'affiche sur l'ordinateur, puis la réponse revient (`consent-response`, appariée par `requestId`).
 * Refus par défaut. Une seule demande à la fois : le bridge les sérialise déjà ; une seconde (appel
 * concurrent inattendu) est refusée aussitôt, sans rien envoyer, pour ne jamais empiler des boîtes de
 * dialogue. Sans réponse après le délai, ou si le bridge s'arrête (`signal`), la demande est
 * abandonnée et la coque reçoit `consent-cancel` pour fermer l'affichage. Une réponse dont le
 * `requestId` est inconnu ou périmé est ignorée ; une saisie qui ne correspond pas à ce que la
 * demande attend est refusée. Rien n'est journalisé : la réponse peut porter un secret.
 */
export class ShellLocalConsent implements LocalConsent {
  readonly interactive = true;
  private open: Open | null = null;
  private nextRequestId = 0;
  private readonly timeoutMs: number;

  constructor(
    private readonly send: (message: BridgeHostMessage) => void,
    options: ShellLocalConsentOptions = {},
  ) {
    this.timeoutMs = options.timeoutMs ?? DEFAULT_CONSENT_TIMEOUT_MS;
  }

  ask(prompt: LinkPrompt, signal: AbortSignal): Promise<LinkDecision> {
    if (signal.aborted || this.open) return Promise.resolve(REFUSED);
    const requestId = this.nextRequestId++;
    return new Promise<LinkDecision>((resolve) => {
      const finish = (decision: LinkDecision, cancelShell: boolean) => {
        if (this.open?.requestId !== requestId) return;
        this.open = null;
        clearTimeout(timer);
        signal.removeEventListener("abort", onAbort);
        if (cancelShell) this.send({ type: "consent-cancel", requestId });
        resolve(decision);
      };
      const timer = setTimeout(
        () => finish({ approved: false, reason: "timeout" }, true),
        this.timeoutMs,
      );
      const onAbort = () => finish(REFUSED, true);
      signal.addEventListener("abort", onAbort, { once: true });
      this.open = {
        requestId,
        collects: prompt.collects,
        storedCredential: prompt.storedCredential === true,
        settle: (decision) => finish(decision, false),
      };
      this.send({ type: "consent-request", requestId, prompt });
    });
  }

  /** Réponse de la coque (déjà validée par `parseShellToHostMessage`). */
  handleResponse(requestId: number, decision: ConsentAnswer): void {
    const open = this.open;
    if (open?.requestId !== requestId) return;
    if (!decision.approved) return open.settle(REFUSED);
    const { credential, clearCredential, oauthClient } = decision;
    if (oauthClient !== undefined) {
      // Un client OAuth (#286) ne répond qu'à la demande qui en attend un, sans autre saisie.
      const allowed =
        open.collects === "oauth_client" && credential === undefined && clearCredential !== true;
      return open.settle(allowed ? { approved: true, oauthClient } : REFUSED);
    }
    if (clearCredential) {
      // Suppression de la clé rangée : seulement si la demande en annonçait une, et sans nouvelle saisie.
      const allowed =
        open.storedCredential &&
        open.collects !== "none" &&
        open.collects !== "oauth_client" &&
        credential === undefined;
      return open.settle(allowed ? { approved: true, clearCredential: true } : REFUSED);
    }
    if (credential === undefined) return open.settle({ approved: true });
    const expected =
      open.collects === "access_key" ? "headers" : open.collects === "environment" ? "env" : null;
    open.settle(credential.kind === expected ? { approved: true, credential } : REFUSED);
  }
}
