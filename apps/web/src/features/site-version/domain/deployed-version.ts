/**
 * Le site affiché dans l'onglet est-il plus ancien que celui qui est déployé ? Chaque déploiement
 * a un identifiant (`deploymentId`) ; deux identifiants différents signifient qu'une nouvelle
 * version est en ligne. Sans l'un des deux (développement local, réponse illisible), on ne peut pas
 * le savoir : jamais « en retard », pour ne pas afficher un bandeau à tort.
 */
export function isSiteOutdated(running: string | null, deployed: string | null): boolean {
  if (!running || !deployed) return false;
  return running !== deployed;
}
