import { errorMessage } from "../domain/errors";
import { FrameCadence } from "../domain/browser/frame-cadence";
import { shownUrl, type BrowserRuntime } from "./browser-runtime";
import type { BrowserAudience } from "./ports/browser-audience";
import type { BrowserFrameChannel } from "./ports/browser-frame-channel";
import type { BrowserFrameImage, BrowserPage } from "./ports/browser-driver";
import type { Clock } from "./ports/clock";
import type { Logger } from "./ports/logger";

/** Ce que l'on retient d'une session de navigation pour son flux : page captée, cadence, numéro d'image. */
interface Stream {
  /** Page dont le flux tourne (`undefined` : aucune capture en cours). */
  page: BrowserPage | undefined;
  readonly cadence: FrameCadence;
  seq: number;
  /** Démarrages et arrêts exécutés l'un après l'autre, dans l'ordre des demandes. */
  chain: Promise<void>;
}

/** Bornes du protocole (`MAX_BROWSER_FRAMES_PER_SECOND`, `this.deps.limits.maxDataLength`), fournies par la composition. */
export interface BrowserFrameLimits {
  maxPerSecond: number;
  maxDataLength: number;
}

export interface BrowserFrameStreamDeps {
  limits: BrowserFrameLimits;
  audience: BrowserAudience;
  channel: BrowserFrameChannel;
  clock: Clock;
  logger: Logger;
}

/**
 * Flux d'images du navigateur d'un agent vers les connexions qui le regardent. La capture ne tourne
 * que si la page est `active` ET qu'au moins une connexion regarde : elle démarre au premier
 * spectateur et s'arrête au dernier. Chaque connexion reçoit au plus `limits.maxPerSecond`
 * images par seconde (`limits`) ; une image trop grosse, ou destinée à une connexion en retard, est sautée
 * (jamais mise en file). Les images ne passent jamais par le publieur d'événements (ni diffusion, ni
 * journal, ni serveur).
 */
export class BrowserFrameStream {
  private readonly streams = new WeakMap<BrowserRuntime, Stream>();

  constructor(private readonly deps: BrowserFrameStreamDeps) {}

  /**
   * Met la capture en accord avec l'état courant (page active, spectateurs). `newWatcher` : une
   * connexion vient de commencer à regarder, elle reçoit aussitôt une image de la page. Ne lève jamais.
   */
  refresh(runtime: BrowserRuntime, newWatcher?: string): Promise<void> {
    const stream = this.streamOf(runtime);
    // Un rejet est journalisé et ne bloque pas les mises à jour suivantes.
    stream.chain = stream.chain
      .then(() => this.apply(runtime, stream, newWatcher))
      .catch((err: unknown) => {
        this.deps.logger.error(`navigateur : flux d'images en erreur (${errorMessage(err)})`, err);
      });
    return stream.chain;
  }

  /** La connexion ne regarde plus : sa cadence est oubliée. */
  forget(runtime: BrowserRuntime, watcherId: string): void {
    this.streams.get(runtime)?.cadence.forget(watcherId);
  }

  private streamOf(runtime: BrowserRuntime): Stream {
    let stream = this.streams.get(runtime);
    if (!stream) {
      stream = {
        page: undefined,
        cadence: new FrameCadence(this.deps.limits.maxPerSecond),
        seq: 0,
        chain: Promise.resolve(),
      };
      this.streams.set(runtime, stream);
    }
    return stream;
  }

  private async apply(
    runtime: BrowserRuntime,
    stream: Stream,
    newWatcher: string | undefined,
  ): Promise<void> {
    const { audience, logger } = this.deps;
    const { browser } = runtime;
    const target = runtime.page;
    const wanted =
      target !== undefined && browser.state === "active" && audience.isWatched(browser.agentId);

    if (stream.page && (stream.page !== target || !wanted)) {
      const old = stream.page;
      stream.page = undefined;
      try {
        await old.stopFrames();
      } catch (err) {
        // Page déjà fermée : rien à arrêter ; sinon la cause reste dans le journal local.
        if (old === target)
          logger.error(`navigateur : arrêt du flux en erreur (${errorMessage(err)})`, err);
      }
    }
    if (!wanted) return;
    if (!stream.page) {
      stream.page = target;
      try {
        await target.startFrames((image) => this.dispatch(runtime, target, stream, image));
      } catch (err) {
        stream.page = undefined;
        logger.error(`navigateur : flux d'images impossible (${errorMessage(err)})`, err);
        return;
      }
    }
    if (newWatcher !== undefined && audience.watchers(browser.agentId).includes(newWatcher)) {
      await this.sendCurrent(runtime, target, stream, newWatcher);
    }
  }

  /** Image de la page à l'instant, pour une connexion qui vient de commencer à regarder. */
  private async sendCurrent(
    runtime: BrowserRuntime,
    page: BrowserPage,
    stream: Stream,
    watcherId: string,
  ): Promise<void> {
    try {
      const image = await page.captureFrame();
      stream.cadence.forget(watcherId);
      this.deliver(runtime, stream, [watcherId], image);
    } catch (err) {
      this.deps.logger.error(`navigateur : capture impossible (${errorMessage(err)})`, err);
    }
  }

  /** Image produite par la page : envoyée à chaque connexion qui regarde, sous réserve de cadence. */
  private dispatch(
    runtime: BrowserRuntime,
    page: BrowserPage,
    stream: Stream,
    image: BrowserFrameImage,
  ): void {
    // Flux arrêté ou remplacé entre-temps : l'image ne part pas.
    if (stream.page !== page || runtime.browser.state !== "active") return;
    this.deliver(runtime, stream, this.deps.audience.watchers(runtime.browser.agentId), image);
  }

  private deliver(
    runtime: BrowserRuntime,
    stream: Stream,
    watchers: readonly string[],
    image: BrowserFrameImage,
  ): void {
    if (watchers.length === 0 || image.data.length > this.deps.limits.maxDataLength) return;
    const { channel, clock } = this.deps;
    const { browser } = runtime;
    const now = clock.now();
    let url: string | undefined;
    for (const watcherId of watchers) {
      // Retard : on saute, sans compter l'image dans la cadence de la connexion.
      if (channel.isCongested(watcherId) || !stream.cadence.admit(watcherId, now)) continue;
      stream.seq += 1;
      url ??= shownUrl(runtime);
      channel.send(watcherId, {
        agentId: browser.agentId,
        taskId: browser.taskId,
        seq: stream.seq,
        data: image.data,
        width: image.width,
        height: image.height,
        url,
        timestamp: now,
      });
    }
  }
}
