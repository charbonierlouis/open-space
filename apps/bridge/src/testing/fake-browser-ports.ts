import type {
  BrowserDriver,
  BrowserFrameImage,
  BrowserLaunchOptions,
  BrowserPage,
  BrowserPageState,
  BrowserScreenshot,
} from "../application/ports/browser-driver";
import type { BrowserFrameChannel } from "../application/ports/browser-frame-channel";
import type { BrowserFrame } from "../domain/browser/frame";
import type { BrowserAudience } from "../application/ports/browser-audience";
import type {
  BrowserInstaller,
  BrowserInstallResult,
} from "../application/ports/browser-installer";
import type { BrowserLocator } from "../application/ports/browser-locator";
import type { ElementFacts } from "../domain/browser/element-facts";
import { WatchList } from "../domain/browser/watch-list";

/** Localisation du navigateur : chemin réglable à la main (`null` = aucun navigateur utilisable). */
export class FakeBrowserLocator implements BrowserLocator {
  locations = 0;
  constructor(public executable: string | null = null) {}

  locate(): string | null {
    this.locations += 1;
    return this.executable;
  }
}

/** Installation de Chromium : issue réglable ; `ok` rend le navigateur trouvable. */
export class FakeBrowserInstaller implements BrowserInstaller {
  readonly directory = "/home/u/.open-space/browsers";
  calls = 0;
  outcome: "ok" | "failed" | "ok_but_missing" | "throws" = "ok";

  constructor(private readonly locator: FakeBrowserLocator) {}

  install(_signal: AbortSignal): Promise<BrowserInstallResult> {
    this.calls += 1;
    if (this.outcome === "throws") return Promise.reject(new Error("boom"));
    if (this.outcome === "failed") return Promise.resolve({ ok: false });
    if (this.outcome === "ok") this.locator.executable = "/home/u/.open-space/browsers/chromium";
    return Promise.resolve({ ok: true });
  }
}

/** Page pilotée en mémoire : le test règle les faits des éléments et observe les appels. */
export class FakePage implements BrowserPage {
  url = "about:blank";
  /** Faits par référence (`e1`…) ; absente = élément introuvable. */
  elements = new Map<string, ElementFacts>();
  /** Appels reçus, dans l'ordre (`navigate https://…`, `click e1`, `type e2 (5)`…). */
  readonly calls: string[] = [];
  /** Valeurs saisies (pour vérifier qu'elles arrivent à la page, jamais au journal). */
  readonly typed: string[] = [];
  closed = false;
  /** Le flux d'images est démarré (`startFrames` sans `stopFrames` depuis). */
  framesRunning = false;
  /** Image rendue par `captureFrame`. */
  frameImage: BrowserFrameImage = { data: "SU1BR0U=", width: 1280, height: 800 };
  /** Si défini, `stopFrames` attend cette promesse (arrêt du flux lent). */
  stopFramesGate: Promise<void> | undefined;
  /** Si défini, `close` attend cette promesse (fermeture lente). */
  closeGate: Promise<void> | undefined;
  /** Si défini, `startFrames` échoue avec cette erreur. */
  startFramesError: Error | undefined;
  /** État rendu par `saveState` (cookies, stockage). */
  storage: unknown = { cookies: [{ name: "sid" }] };
  private frameListener: ((frame: BrowserFrameImage) => void) | undefined;
  /** Appelée au `focus` d'un élément : permet à la page de changer le champ (type `password`…). */
  onFocus: ((ref: string) => void) | undefined;
  /** Avis de la page à rapporter à l'agent (téléchargement annulé, navigation bloquée…). */
  notices: string[] = [];
  private closedListeners: Array<() => void> = [];
  snapshotText = '- heading "Titre" [ref=e1]';
  screenshotData: BrowserScreenshot = { data: "AAAA", mediaType: "image/jpeg" };
  /** Appelée avant chaque action : permet de changer la page ou de bloquer l'action. */
  beforeAction: (() => Promise<void> | void) | undefined;
  /** Si défini, l'action suivante échoue avec cette erreur. */
  failWith: Error | undefined;
  /** Si défini, `click` attend cette promesse (action longue, interrompue par « Arrêter »). */
  clickGate: Promise<void> | undefined;
  private rejectGate: ((error: Error) => void) | undefined;

  currentUrl(): string {
    return this.url;
  }

  private async act(label: string): Promise<void> {
    if (this.closed) throw new Error("navigateur fermé");
    this.calls.push(label);
    await this.beforeAction?.();
    if (this.failWith) {
      const error = this.failWith;
      this.failWith = undefined;
      throw error;
    }
  }

  async navigate(url: string): Promise<void> {
    await this.act(`navigate ${url}`);
    this.url = url;
  }

  allowNavigationTo(url: string): void {
    this.calls.push(`allow ${url}`);
  }

  allowNextSubmission(): void {
    this.calls.push("allowSubmission");
  }

  onClosed(listener: () => void): void {
    this.closedListeners.push(listener);
  }

  /** Le navigateur disparaît (processus tué, fermé à la main) sans que le bridge l'ait demandé. */
  disconnect(): void {
    this.closed = true;
    for (const listener of this.closedListeners) listener();
  }

  takeNotices(): string[] {
    const notices = this.notices;
    this.notices = [];
    return notices;
  }

  async focus(ref: string): Promise<void> {
    await this.act(`focus ${ref}`);
    this.onFocus?.(ref);
  }

  inspect(ref: string): Promise<ElementFacts | undefined> {
    this.calls.push(`inspect ${ref}`);
    const facts = this.elements.get(ref);
    return Promise.resolve(facts === undefined ? undefined : { ...facts });
  }

  async click(ref: string): Promise<void> {
    await this.act(`click ${ref}`);
    if (this.clickGate) {
      await new Promise<void>((resolve, reject) => {
        this.rejectGate = reject;
        void this.clickGate!.then(resolve);
      });
    }
  }

  async type(ref: string, text: string, submit: boolean): Promise<void> {
    await this.act(`type ${ref} (${text.length})${submit ? " submit" : ""}`);
    this.typed.push(text);
  }

  async snapshot(): Promise<string> {
    await this.act("snapshot");
    return this.snapshotText;
  }

  async screenshot(): Promise<BrowserScreenshot> {
    await this.act("screenshot");
    return this.screenshotData;
  }

  startFrames(onFrame: (frame: BrowserFrameImage) => void): Promise<void> {
    this.calls.push("startFrames");
    if (this.startFramesError) return Promise.reject(this.startFramesError);
    this.framesRunning = true;
    this.frameListener = onFrame;
    return Promise.resolve();
  }

  async stopFrames(): Promise<void> {
    this.calls.push("stopFrames");
    await this.stopFramesGate;
    this.framesRunning = false;
    this.frameListener = undefined;
  }

  setUserInControl(on: boolean): void {
    this.calls.push(`userInControl ${on}`);
  }

  captureFrame(): Promise<BrowserFrameImage> {
    this.calls.push("captureFrame");
    return Promise.resolve({ ...this.frameImage });
  }

  /** La page produit une image (ignorée si le flux n'est pas démarré, comme un vrai navigateur). */
  emitFrame(image: Partial<BrowserFrameImage> = {}): void {
    this.frameListener?.({ ...this.frameImage, ...image });
  }

  saveState(): Promise<BrowserPageState> {
    this.calls.push("saveState");
    return Promise.resolve({ url: this.url, storage: this.storage });
  }

  async close(): Promise<void> {
    this.calls.push("close");
    // Fermer le navigateur fait échouer l'action en cours.
    this.rejectGate?.(new Error("navigateur fermé"));
    await this.closeGate;
    this.closed = true;
    this.framesRunning = false;
  }
}

/** Pilote en mémoire : un `FakePage` par lancement. */
export class FakeBrowserDriver implements BrowserDriver {
  readonly launches: BrowserLaunchOptions[] = [];
  readonly pages: FakePage[] = [];
  /** Si défini, le prochain lancement échoue. */
  launchError: Error | undefined;
  /** Prépare la page avant de la rendre (éléments connus…). */
  setup: ((page: FakePage) => void) | undefined;
  /** Si défini, l'ouverture d'une fenêtre visible échoue (le navigateur sans fenêtre se lance). */
  visibleLaunchError: Error | undefined;
  /** Si défini, le lancement attend cette promesse. */
  launchGate: Promise<void> | undefined;

  async launch(options: BrowserLaunchOptions): Promise<BrowserPage> {
    this.launches.push(options);
    await this.launchGate;
    if (this.launchError) throw this.launchError;
    if (options.visible && this.visibleLaunchError) throw this.visibleLaunchError;
    const page = new FakePage();
    if (options.restore) {
      page.url = options.restore.url;
      page.storage = options.restore.storage;
    }
    this.setup?.(page);
    this.pages.push(page);
    return page;
  }
}

/** Registre des spectateurs : une `WatchList` par connexion (même règle que l'adapter réel). */
export class FakeBrowserAudience implements BrowserAudience {
  private readonly lists = new Map<string, WatchList>();

  watch(watcherId: string, agentId: string): "added" | "already" | "limit_reached" {
    let list = this.lists.get(watcherId);
    if (!list) this.lists.set(watcherId, (list = new WatchList()));
    return list.watch(agentId);
  }

  unwatch(watcherId: string, agentId: string): void {
    this.lists.get(watcherId)?.unwatch(agentId);
  }

  isWatched(agentId: string): boolean {
    return [...this.lists.values()].some((list) => list.isWatching(agentId));
  }

  watchers(agentId: string): string[] {
    return [...this.lists].filter(([, list]) => list.isWatching(agentId)).map(([id]) => id);
  }

  release(watcherId: string): string[] {
    const agents = this.lists.get(watcherId)?.agents() ?? [];
    this.lists.delete(watcherId);
    return agents;
  }
}

/** Canal des images en mémoire : garde ce qui est envoyé à chaque connexion. */
export class FakeBrowserFrameChannel implements BrowserFrameChannel {
  readonly sent: Array<{ watcherId: string; frame: BrowserFrame }> = [];
  /** Connexions en retard (tampon d'envoi plein). */
  readonly congested = new Set<string>();

  isCongested(watcherId: string): boolean {
    return this.congested.has(watcherId);
  }

  send(watcherId: string, frame: BrowserFrame): void {
    this.sent.push({ watcherId, frame });
  }

  to(watcherId: string): BrowserFrame[] {
    return this.sent.filter((s) => s.watcherId === watcherId).map((s) => s.frame);
  }
}
