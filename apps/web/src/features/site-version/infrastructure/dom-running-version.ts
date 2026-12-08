import type { RunningVersion } from "../application/watch-site-version";

/** Élément racine tel que lu ici (`data-dpl-id`, posé par Next quand `deploymentId` est configuré). */
interface RootElement {
  readonly dataset: { readonly dplId?: string };
}

export function readRunningDeploymentId(root: RootElement | null): string | null {
  const id = root?.dataset.dplId;
  return id ? id : null;
}

/** Identifiant du déploiement de la page chargée : `data-dpl-id` de `<html>` ; `null` en développement. */
export class DomRunningVersion implements RunningVersion {
  current(): string | null {
    return readRunningDeploymentId(
      typeof document === "undefined" ? null : document.documentElement,
    );
  }
}
