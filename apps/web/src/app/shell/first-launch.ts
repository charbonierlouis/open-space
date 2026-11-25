/**
 * Faut-il ouvrir d'office la fenêtre de connexion ? Au premier lancement : stockage lu, aucun token
 * enregistré, et pas déjà proposée dans cette session d'onglet.
 */
export function shouldPromptConnection(input: {
  ready: boolean;
  hasToken: boolean;
  alreadyPrompted: boolean;
}): boolean {
  return input.ready && !input.hasToken && !input.alreadyPrompted;
}
