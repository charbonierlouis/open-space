import { isSiteOutdated } from "../domain/deployed-version";

/** Identifiant du déploiement actuellement en ligne ; `null` s'il est inconnu (échec, développement). */
export interface DeployedVersionSource {
  fetch(): Promise<string | null>;
}

/** Identifiant du déploiement dont l'onglet a chargé la page ; `null` en développement. */
export interface RunningVersion {
  current(): string | null;
}

/** Déclencheur périodique ; renvoie l'arrêt. */
export interface VersionClock {
  every(ms: number, task: () => void): () => void;
}

/** Signal « l'onglet redevient visible » ; renvoie l'arrêt. */
export interface VisibilitySignal {
  onVisible(listener: () => void): () => void;
}

/** Période de vérification de la version déployée. */
export const SITE_VERSION_POLL_MS = 10 * 60_000;

/**
 * Cas d'usage : repérer qu'un onglet resté ouvert est plus ancien que le site déployé (#155). La
 * vérification a lieu au retour sur l'onglet et toutes les 10 minutes. Sans identifiant de la page
 * (développement), rien n'est surveillé. Une fois en retard, la surveillance s'arrête.
 */
export class WatchSiteVersion {
  constructor(
    private readonly source: DeployedVersionSource,
    private readonly running: RunningVersion,
    private readonly clock: VersionClock,
    private readonly visibility: VisibilitySignal,
  ) {}

  /** Démarre la surveillance ; `onOutdated(true)` est appelé une fois. Renvoie l'arrêt. */
  start(onOutdated: (outdated: boolean) => void): () => void {
    const own = this.running.current();
    if (!own) return () => {};
    let stopped = false;
    const stops: (() => void)[] = [];
    const stop = () => {
      stopped = true;
      for (const s of stops.splice(0)) s();
    };
    const check = () => {
      this.source
        .fetch()
        .then((deployed) => {
          if (stopped || !isSiteOutdated(own, deployed)) return;
          stop();
          onOutdated(true);
        })
        .catch(() => {
          // Réseau indisponible : on réessaiera à la prochaine échéance.
        });
    };
    stops.push(this.clock.every(SITE_VERSION_POLL_MS, check), this.visibility.onVisible(check));
    return stop;
  }
}
