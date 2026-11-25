/** Une demande de fermeture (Fermer, fond, Échap) est-elle prise en compte ? */
export function canRequestClose(input: {
  alreadyClosing: boolean;
  /** Raison d'un blocage de la fermeture (ex. opération en cours), sinon `undefined`. */
  blockedReason: string | undefined;
}): boolean {
  return !input.alreadyClosing && input.blockedReason === undefined;
}

/** Libellé accessible du bouton de fermeture : « Fermer », ou la raison du blocage. */
export function closeButtonLabel(blockedReason: string | undefined): string {
  return blockedReason ?? "Fermer";
}
