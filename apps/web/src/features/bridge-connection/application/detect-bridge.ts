import type {
  BridgeEndpoint,
  BridgeTransport,
  Scheduler,
  TransportHandle,
  VisibilitySource,
} from "./ports";

/** Délai entre deux sondes, et durée maximale d'une sonde restée sans réponse. */
export const DETECT_INTERVAL_MS = 2_000;

/**
 * Cas d'usage : repérer l'application de bureau sur cet ordinateur (#82), sans code ni token. Une
 * sonde ouvre la connexion à l'adresse par défaut puis la referme : si elle s'ouvre, l'application
 * tourne. Les sondes se répètent jusqu'à la détection ou l'arrêt, sauf onglet caché (pause).
 */
export class DetectBridge {
  constructor(
    private readonly transport: BridgeTransport,
    private readonly scheduler: Scheduler,
    private readonly endpoint: BridgeEndpoint,
    private readonly visibility: VisibilitySource,
  ) {}

  /** Lance la surveillance ; renvoie l'arrêt. `onFound` n'est appelé qu'une fois. */
  watch(onFound: () => void): () => void {
    let stopped = false;
    let cancelTimer: (() => void) | null = null;
    let handle: TransportHandle | null = null;

    const closeProbe = () => {
      handle?.close();
      handle = null;
    };
    const pause = () => {
      cancelTimer?.();
      cancelTimer = null;
      closeProbe();
    };
    let stopVisibility: () => void = () => {};
    const stop = () => {
      stopped = true;
      pause();
      stopVisibility();
    };
    const retryLater = () => {
      closeProbe();
      cancelTimer?.();
      cancelTimer = this.scheduler.schedule(DETECT_INTERVAL_MS, probe);
    };
    const found = () => {
      if (stopped) return;
      stop();
      onFound();
    };
    const probe = () => {
      if (stopped || !this.visibility.isVisible()) return;
      let closedEarly = false;
      const opened = this.transport.open(this.endpoint.urlFor(this.endpoint.defaultPort()), {
        onOpen: () => (handle ? found() : (closedEarly = true)),
        onActivity: () => {},
        onSignal: () => {},
        onMessage: () => {},
        onClose: () => {
          if (!stopped) retryLater();
        },
      });
      handle = opened;
      // Délai de la sonde : sans réponse, on la ferme et on recommence.
      cancelTimer = this.scheduler.schedule(DETECT_INTERVAL_MS, retryLater);
      if (closedEarly) found();
    };

    // Onglet caché : plus de sonde ; elle reprend dès qu'il redevient visible.
    stopVisibility = this.visibility.onChange(() => {
      if (stopped) return;
      if (!this.visibility.isVisible()) pause();
      else if (handle === null && cancelTimer === null) probe();
    });
    probe();
    return stop;
  }
}
