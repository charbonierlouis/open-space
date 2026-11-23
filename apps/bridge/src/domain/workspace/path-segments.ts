/** Découpe un chemin en segments non vides (pur : aucun accès à `node:path`). */
export function pathSegments(path: string, separator = "/"): string[] {
  return path.split(separator).filter((segment) => segment !== "");
}

/**
 * Vrai si `candidate` est `root` ou un descendant. Comparaison par segments entiers : `/racine-evil`
 * est hors de `/racine`. Les deux chemins sont absolus et déjà normalisés (réels).
 */
export function isInside(root: string, candidate: string, separator = "/"): boolean {
  const rootSegments = pathSegments(root, separator);
  const candidateSegments = pathSegments(candidate, separator);
  if (candidateSegments.length < rootSegments.length) return false;
  return rootSegments.every((segment, index) => candidateSegments[index] === segment);
}
