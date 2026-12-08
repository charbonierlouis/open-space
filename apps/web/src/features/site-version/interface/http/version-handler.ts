/** Ce que la route lit : l'identifiant du déploiement en cours (aucune autre information). */
export interface DeploymentIdSource {
  deploymentId(): string | null;
}

/**
 * `GET /api/version` : publique, jamais mise en cache. Ne renvoie que l'identifiant de déploiement,
 * que la page expose déjà (`data-dpl-id`) : rien d'autre ne doit y être ajouté.
 */
export function getSiteVersion(source: DeploymentIdSource): Response {
  return Response.json(
    { deploymentId: source.deploymentId() },
    { headers: { "Cache-Control": "no-store" } },
  );
}
