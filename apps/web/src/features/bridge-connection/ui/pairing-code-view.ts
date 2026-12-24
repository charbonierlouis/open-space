/** Saisie du code affiché par l'application de bureau (#252) : textes et états, sans aucun mot technique. */
import type { BridgeState } from "../domain/connection-state";

export const PAIRING_TEXT = {
  mobile: "Open Space se relie depuis l'ordinateur où l'application est installée",
  detecting: "Chargement…",
  label: "Code affiché par l'application (ex. K7M-4QX)",
  placeholder: "K7M-4QX",
  submit: "Relier",
  later: "Plus tard",
  close: "Terminer",
  malformed: "Ce code n'est pas complet : il compte 6 caractères, comme K7M-4QX.",
  refused: "Code refusé ou expiré : recopiez le dernier code affiché par Open Space.",
  outdatedLink: "Saisissez le code affiché par Open Space pour vous relier à nouveau.",
  tooManyAttempts: "Trop d'essais : attendez le nouveau code affiché par Open Space.",
  notRunning:
    "Open Space ne tourne pas sur cet ordinateur : téléchargez l'application ci-dessus ou ouvrez-la, puis réessayez.",
  interrupted: "La liaison n'a pas abouti : recopiez le dernier code affiché par Open Space.",
  reload: "Cette page n'est plus à jour : rechargez-la.",
  unknownRefusal: "Liaison refusée : relancez l'application Open Space, puis réessayez.",
  connecting: "Liaison en cours…",
  updateRequired: "Une mise à jour d'Open Space est nécessaire.",
  connected: "Votre ordinateur est relié.",
  safariHint:
    "Safari peut bloquer la liaison avec votre ordinateur. Essayez avec Chrome ou Firefox.",
} as const;

export interface PairingCodeView {
  /** Message annoncé ; vide avant toute saisie. */
  message: string;
  tone: "pending" | "ok" | "error";
  /** Le champ est en cause : code mal formé ou refusé. */
  invalidField: boolean;
  /** Une liaison est en cours : pas de second envoi. */
  busy: boolean;
  connected: boolean;
  safariHint: string;
}

interface Context {
  /** Le dernier envoi était mal formé (contrôle local, rien n'est parti). */
  malformed: boolean;
  safari: boolean;
  protocol: string | null;
}

const error = (message: string, invalidField = false) =>
  ({ message, tone: "error", invalidField }) as const;

function rejection(state: BridgeState) {
  switch (state.rejection) {
    case "invalid_code":
      return error(PAIRING_TEXT.refused, true);
    case "invalid_token":
      // Refus de la liaison enregistrée, à la reconnexion automatique : rien n'a été saisi.
      return error(PAIRING_TEXT.outdatedLink);
    case "too_many_attempts":
      return error(PAIRING_TEXT.tooManyAttempts);
    case "pairing_interrupted":
    case "handshake_timeout":
    case "invalid_message":
      return error(PAIRING_TEXT.interrupted);
    case "protocol_mismatch":
      return error(PAIRING_TEXT.reload);
    default:
      return error(PAIRING_TEXT.unknownRefusal);
  }
}

function connectionMessage(state: BridgeState) {
  const idle = { message: "", tone: "pending", invalidField: false } as const;
  switch (state.status) {
    case "connected":
      return { ...idle, message: PAIRING_TEXT.connected, tone: "ok" } as const;
    case "connecting":
      // Nouvelle tentative : l'échec reste affiché, sinon le message clignoterait.
      return state.attempt > 0
        ? error(PAIRING_TEXT.notRunning)
        : { ...idle, message: PAIRING_TEXT.connecting };
    case "disconnected":
      return state.rejection ? rejection(state) : error(PAIRING_TEXT.notRunning);
    case "rejected":
      return rejection(state);
    case "update_required":
      return { ...idle, message: PAIRING_TEXT.updateRequired };
    case "idle":
      return idle;
  }
}

export function pairingCodeView(state: BridgeState, context: Context): PairingCodeView {
  const connected = state.status === "connected";
  // Une reconnexion automatique peut aboutir après une saisie mal formée : la liaison l'emporte.
  const shown =
    context.malformed && !connected
      ? error(PAIRING_TEXT.malformed, true)
      : connectionMessage(state);
  const blockedBySafari =
    context.safari && context.protocol === "https:" && state.attempt > 0 && shown.tone === "error";
  return {
    ...shown,
    busy: state.status === "connecting" && state.attempt === 0,
    connected,
    safariHint: blockedBySafari ? PAIRING_TEXT.safariHint : "",
  };
}
