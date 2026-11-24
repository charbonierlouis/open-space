/** Nombre maximal de connexions simultanées n'ayant pas encore fait leur `app.hello`. */
export const MAX_PENDING_CONNECTIONS = 8;

/** Taille maximale d'un message reçu avant appairage (un `app.hello` tient en quelques dizaines d'octets). */
export const MAX_PREAUTH_MESSAGE_BYTES = 4 * 1024;

/** Taille maximale d'un message reçu après appairage. */
export const MAX_MESSAGE_BYTES = 1024 * 1024;

export type AdmissionDecision = "admit" | "try_again_later";

/** Décide d'admettre une nouvelle connexion selon le nombre de connexions en attente d'appairage. */
export function admitConnection(pendingCount: number): AdmissionDecision {
  return pendingCount < MAX_PENDING_CONNECTIONS ? "admit" : "try_again_later";
}

/** Un message dépasse-t-il la taille permise pour l'état (authentifié ou non) de sa connexion ? */
export function isMessageTooLarge(bytes: number, authenticated: boolean): boolean {
  return bytes > (authenticated ? MAX_MESSAGE_BYTES : MAX_PREAUTH_MESSAGE_BYTES);
}
