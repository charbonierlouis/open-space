/** Canaux IPC entre la fenêtre d'accord (#156) et le processus principal ; communs au préchargement. */
export const CONSENT_CHANNELS = {
  /** `invoke` : texte de la demande à afficher. */
  load: "open-space:consent:load",
  /** `invoke` : réponse « Autoriser » avec la saisie masquée éventuelle. */
  submit: "open-space:consent:submit",
  /** `send` : « Refuser » (bouton ou Échap). */
  cancel: "open-space:consent:cancel",
} as const;
