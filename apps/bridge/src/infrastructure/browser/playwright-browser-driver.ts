import {
  chromium,
  type Browser,
  type BrowserContext,
  type Page,
  type Request,
  type Route,
} from "playwright-core";
import type {
  BrowserDriver,
  BrowserFrameImage,
  BrowserLaunchOptions,
  BrowserPage,
  BrowserPageState,
  BrowserScreenshot,
} from "../../application/ports/browser-driver";
import type { BrowserPolicy } from "../../domain/browser/browser-policy";
import { PASSWORD_HINT } from "../../domain/browser/classify-browser-action";
import { displayableUrl } from "../../domain/browser/displayable-url";
import { isNavigationAllowed } from "../../domain/browser/navigation-filter";
import type { ElementFacts } from "../../domain/browser/element-facts";
import { ELEMENT_FACTS_SCRIPT } from "./element-facts-script";

/** Fenêtre d'affichage fixe (alignée sur les images `browser.frame`). */
const VIEWPORT = { width: 1280, height: 800 };
const ACTION_TIMEOUT_MS = 15_000;
const NAVIGATION_TIMEOUT_MS = 30_000;
const LAUNCH_TIMEOUT_MS = 30_000;
/** Délai pour retrouver l'élément d'une référence (il est censé exister déjà). */
const INSPECT_TIMEOUT_MS = 3_000;
/** Attente après un clic ou une saisie pour que leurs effets différés soient vus du filet. */
const SETTLE_MS = 150;
const SCREENSHOT_QUALITY = 60;
/** Cadence de capture à la source (le cas d'usage borne ensuite chaque connexion à 8 images/s). */
const SCREENCAST_FPS = 12;

/** Ce que `saveState` met dans `BrowserPageState.storage` : stockage du contexte et hôtes approuvés. */
interface SavedStorage {
  storageState: Awaited<ReturnType<BrowserContext["storageState"]>>;
  approvedHosts: string[];
}

/**
 * Adapter du port `BrowserDriver` avec `playwright-core` : un processus de navigateur PAR session
 * (profil temporaire géré par Playwright, supprimé à la fermeture), un contexte neuf sans état
 * (ni cookies ni stockage), aucune permission du navigateur, téléchargements refusés, sélecteur de
 * fichier ignoré, fenêtres surgissantes fermées, boîtes de dialogue rejetées. On lance l'exécutable
 * DÉTECTÉ (`executablePath`), jamais celui d'un autre canal.
 */
// Une chaîne passée à `evaluate` est une expression : elle n'est pas appelée avec l'élément. On
// construit donc une vraie fonction (sans transpileur) à partir du script.
const FACTS_FUNCTION = new Function("el", `return (${ELEMENT_FACTS_SCRIPT})(el);`) as (
  el: unknown,
) => ElementFacts;

export class PlaywrightBrowserDriver implements BrowserDriver {
  private readonly open = new Set<Browser>();

  /** Navigateurs actuellement ouverts (suivi pour les essais : fermé = processus terminé). */
  get openBrowsers(): number {
    return this.open.size;
  }

  /** Onglets actuellement ouverts, tous navigateurs confondus (suivi pour les essais). */
  get openPages(): number {
    let count = 0;
    for (const browser of this.open) {
      for (const context of browser.contexts()) count += context.pages().length;
    }
    return count;
  }

  async launch(options: BrowserLaunchOptions): Promise<BrowserPage> {
    const browser = await chromium.launch({
      executablePath: options.executable,
      headless: options.visible !== true,
      timeout: LAUNCH_TIMEOUT_MS,
      // Le bac à sable de Chromium est gardé, sauf pour root (conteneurs) où il ne démarre pas, ou si
      // l'opérateur le désactive explicitement (`OPEN_SPACE_BROWSER_NO_SANDBOX=1`, CI dont le noyau
      // interdit les espaces de noms utilisateur non privilégiés).
      chromiumSandbox:
        process.env.OPEN_SPACE_BROWSER_NO_SANDBOX !== "1" &&
        (typeof process.getuid === "function" ? process.getuid() !== 0 : true),
      args: ["--disable-extensions"],
    });
    this.open.add(browser);
    browser.on("disconnected", () => this.open.delete(browser));
    try {
      const saved = options.restore ? savedStorageOf(options.restore) : undefined;
      const context = await browser.newContext({
        viewport: VIEWPORT,
        // Prise de main : cookies et stockage local de la page de l'agent.
        ...(saved ? { storageState: saved.storageState } : {}),
        acceptDownloads: false,
        permissions: [],
        serviceWorkers: "block",
      });
      context.setDefaultTimeout(ACTION_TIMEOUT_MS);
      context.setDefaultNavigationTimeout(NAVIGATION_TIMEOUT_MS);
      const guard = new NavigationGuard(
        options.allowedDomains === undefined ? {} : { allowedDomains: options.allowedDomains },
      );
      // Filet : une navigation de premier niveau hors liste (déclenchée par la page, une redirection
      // ou un script) n'aboutit jamais ; `navigate` passe par l'approbation de l'hôte demandé.
      // Posé avant l'ouverture de la page, et attendu.
      await context.route("**/*", (route) => guard.handle(route));
      // Les hôtes que l'utilisateur avait approuvés pour la session le restent dans la fenêtre visible.
      for (const host of saved?.approvedHosts ?? []) guard.approvedHosts.add(host);
      const page = await context.newPage();
      const restored = new PlaywrightPage(browser, context, page, guard);
      if (options.restore) await restored.reopen(options.restore.url);
      return restored;
    } catch (err) {
      await browser.close().catch(() => {});
      throw err;
    }
  }
}

/**
 * Filet des navigations de premier niveau, posé sur `context.route`. Il refuse :
 *  - toute adresse hors `http(s)` ou hors liste (hôtes approuvés exceptés) ;
 *  - toute redirection HTTP vers une telle adresse (suivie à la main : `maxRedirects: 0`) ;
 *  - tout envoi de formulaire (méthode autre que GET) que l'utilisateur n'a pas approuvé, qu'un
 *    clic ou un script le déclenche (accord ponctuel : `allowSubmission`, consommé une fois).
 * Les raisons de refus sont gardées en avis pour l'agent. Aucune exception ne doit sortir du
 * gestionnaire (elle ferait quitter Node).
 */
export class NavigationGuard {
  readonly approvedHosts = new Set<string>();
  readonly notices: string[] = [];
  private submissionAllowed = false;
  private userControls = false;

  constructor(readonly policy: BrowserPolicy) {}

  /**
   * Prise de main : l'utilisateur pilote sa fenêtre, ses navigations (formulaires, SSO, captcha,
   * autres domaines) ne sont pas filtrées. À la reprise (`false`), les règles de l'agent reviennent ;
   * aucun hôte visité par l'utilisateur n'est approuvé pour autant.
   */
  userInControl(on: boolean): void {
    this.userControls = on;
    this.submissionAllowed = false;
  }

  get isUserInControl(): boolean {
    return this.userControls;
  }

  allowSubmission(): void {
    this.submissionAllowed = true;
  }

  /** Fin de l'action : un accord non consommé ne survit pas. */
  closeSubmissionWindow(): void {
    this.submissionAllowed = false;
  }

  isAllowed(url: string): boolean {
    return isNavigationAllowed(this.policy, this.approvedHosts, url);
  }

  notice(text: string): void {
    if (this.notices.length < 10) this.notices.push(text);
  }

  async handle(route: Route): Promise<void> {
    try {
      await this.decide(route);
    } catch {
      // Cadre introuvable, page déjà fermée, réseau en erreur : on refuse, sans jamais lever.
      await route.abort("failed").catch(() => {});
    }
  }

  private async decide(route: Route): Promise<void> {
    if (this.userControls) {
      await route.continue().catch(() => {});
      return;
    }
    const request = route.request();
    if (!request.isNavigationRequest() || !isMainFrame(request)) {
      await route.continue().catch(() => {});
      return;
    }
    const url = request.url();
    if (!this.isAllowed(url)) {
      this.notice(`Navigation vers ${displayableUrl(url)} bloquée : hors des domaines autorisés.`);
      await route.abort("blockedbyclient").catch(() => {});
      return;
    }
    if (request.method() !== "GET" && request.method() !== "HEAD") {
      if (!this.submissionAllowed) {
        this.notice(
          "Envoi de formulaire bloqué : seul un envoi approuvé par l'utilisateur est permis.",
        );
        // 204 : le navigateur ne navigue pas et la page reste telle quelle (pas de page d'erreur).
        await route.fulfill({ status: 204 }).catch(() => {});
        return;
      }
      // Accord consommé : un seul envoi.
      this.submissionAllowed = false;
    }
    // Redirections suivies à la main : chaque destination repasse par le filet.
    const response = await route.fetch({ maxRedirects: 0 });
    const location =
      response.status() >= 300 && response.status() < 400
        ? response.headers()["location"]
        : undefined;
    if (location !== undefined) {
      let target: string | undefined;
      try {
        target = new URL(location, url).href;
      } catch {
        target = undefined;
      }
      if (target === undefined || !this.isAllowed(target)) {
        this.notice(
          `Redirection vers ${target === undefined ? "une adresse illisible" : displayableUrl(target)} bloquée : hors des domaines autorisés.`,
        );
        await route.abort("blockedbyclient").catch(() => {});
        return;
      }
    }
    await route.fulfill({ response }).catch(() => {});
  }
}

/** Cadre principal ? Une fenêtre surgissante pas encore créée n'a pas de cadre : filtre appliqué. */
function isMainFrame(request: Request): boolean {
  try {
    return request.frame().parentFrame() === null;
  } catch {
    return true;
  }
}

/** `storage` d'un état sauvegardé, relu avec méfiance (venu de `saveState`, mais opaque au cas d'usage). */
function savedStorageOf(state: BrowserPageState): SavedStorage | undefined {
  const storage = state.storage as Partial<SavedStorage> | undefined;
  if (!storage || typeof storage !== "object" || !storage.storageState) return undefined;
  return {
    storageState: storage.storageState,
    approvedHosts: Array.isArray(storage.approvedHosts) ? storage.approvedHosts : [],
  };
}

class PlaywrightPage implements BrowserPage {
  private closing = false;
  private screencasting = false;

  constructor(
    private readonly browser: Browser,
    private readonly context: BrowserContext,
    private readonly page: Page,
    private readonly guard: NavigationGuard,
  ) {
    page.on("dialog", (dialog) => void dialog.dismiss().catch(() => {}));
    page.on("download", (download) => {
      guard.notice(
        "Un téléchargement a été annulé : le navigateur de l'agent n'enregistre aucun fichier.",
      );
      void download.cancel().catch(() => {});
    });
    // Sélecteur de fichier ignoré : aucun fichier n'est jamais choisi.
    page.on("filechooser", (chooser) => {
      guard.notice("Un sélecteur de fichier a été ignoré : l'agent n'envoie aucun fichier.");
      void chooser.setFiles([]).catch(() => {});
    });
    // Un onglet ouvert par la page n'est ni vu ni piloté : fermé aussitôt.
    context.on("page", (other) => {
      // (sauf pendant la prise de main : l'utilisateur peut avoir besoin d'une fenêtre d'identification).
      if (other !== page && !guard.isUserInControl) void other.close().catch(() => {});
    });
  }

  currentUrl(): string {
    return this.page.url();
  }

  /** Prise de main : rouvre l'adresse de la page de l'agent (hors `about:blank`) ; un échec laisse la page vide. */
  async reopen(url: string): Promise<void> {
    if (!/^https?:/i.test(url)) return;
    try {
      await this.page.goto(url, { waitUntil: "domcontentloaded" });
    } catch {
      // Page injoignable : la fenêtre s'ouvre quand même, l'utilisateur voit l'état réel.
    }
  }

  async saveState(): Promise<BrowserPageState> {
    const saved: SavedStorage = {
      storageState: await this.context.storageState(),
      approvedHosts: [...this.guard.approvedHosts],
    };
    return { url: this.page.url(), storage: saved };
  }

  async startFrames(onFrame: (frame: BrowserFrameImage) => void): Promise<void> {
    if (this.screencasting) return;
    this.screencasting = true;
    try {
      await this.page.screencast.start({
        size: VIEWPORT,
        quality: SCREENSHOT_QUALITY,
        fps: SCREENCAST_FPS,
        onFrame: ({ data, viewportWidth, viewportHeight }) =>
          onFrame({
            data: data.toString("base64"),
            width: Math.min(viewportWidth, VIEWPORT.width),
            height: Math.min(viewportHeight, VIEWPORT.height),
          }),
      });
    } catch (err) {
      this.screencasting = false;
      throw err;
    }
  }

  async stopFrames(): Promise<void> {
    if (!this.screencasting) return;
    this.screencasting = false;
    await this.page.screencast.stop();
  }

  async captureFrame(): Promise<BrowserFrameImage> {
    const image = await this.page.screenshot({
      type: "jpeg",
      quality: SCREENSHOT_QUALITY,
      scale: "css",
    });
    return { data: image.toString("base64"), width: VIEWPORT.width, height: VIEWPORT.height };
  }

  async navigate(url: string): Promise<void> {
    try {
      this.guard.approvedHosts.add(new URL(url).hostname.toLowerCase());
    } catch {
      // Adresse illisible : `goto` refusera.
    }
    await this.page.goto(url, { waitUntil: "domcontentloaded" });
    this.checkLocation();
  }

  allowNavigationTo(url: string): void {
    try {
      this.guard.approvedHosts.add(new URL(url).hostname.toLowerCase());
    } catch {
      // Sans hôte lisible, rien à autoriser.
    }
  }

  allowNextSubmission(): void {
    this.guard.allowSubmission();
  }

  async focus(ref: string): Promise<void> {
    await this.page.getByRef(ref).focus();
  }

  onClosed(listener: () => void): void {
    // Navigateur disparu OU page fermée (bouton de la fenêtre) : une seule notification.
    let notified = false;
    const notify = () => {
      if (this.closing || notified) return;
      notified = true;
      listener();
    };
    this.browser.on("disconnected", notify);
    this.page.on("close", notify);
  }

  setUserInControl(on: boolean): void {
    this.guard.userInControl(on);
  }

  takeNotices(): string[] {
    return this.guard.notices.splice(0);
  }

  async inspect(ref: string): Promise<ElementFacts | undefined> {
    try {
      const facts = await this.page
        .getByRef(ref)
        .evaluate<ElementFacts, undefined>(FACTS_FUNCTION, undefined, {
          timeout: INSPECT_TIMEOUT_MS,
        });
      return normalizeFacts(facts);
    } catch {
      return undefined;
    }
  }

  async click(ref: string): Promise<void> {
    try {
      await this.page.getByRef(ref).click();
    } finally {
      await this.settle();
      this.guard.closeSubmissionWindow();
    }
    this.checkLocation();
  }

  async type(ref: string, text: string, submit: boolean): Promise<void> {
    const locator = this.page.getByRef(ref);
    try {
      await locator.fill(text);
      if (submit) await locator.press("Enter");
    } finally {
      await this.settle();
      this.guard.closeSubmissionWindow();
    }
    this.checkLocation();
  }

  /** Laisse arriver les effets différés d'une action (téléchargement, navigation refusée). */
  private settle(): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, SETTLE_MS));
  }

  /**
   * Défense en profondeur : si la page se trouve malgré tout hors liste (navigation que le filet
   * n'a pas vue), elle est vidée et l'action échoue.
   */
  private checkLocation(): void {
    const url = this.page.url();
    if (!/^https?:/i.test(url) || this.guard.isAllowed(url)) return;
    void this.page.goto("about:blank").catch(() => {});
    throw new Error("la page est sortie des domaines autorisés");
  }

  /** Arbre d'accessibilité dont les valeurs des champs de mot de passe sont remplacées par `•••`. */
  async snapshot(): Promise<string> {
    const text = await this.page.ariaSnapshot({ mode: "ai" });
    return maskSecrets(text, await this.secretValues());
  }

  /** Valeurs non vides des champs de mot de passe de tous les cadres (iframes comprises). */
  private async secretValues(): Promise<string[]> {
    const values = new Set<string>();
    for (const frame of this.page.frames()) {
      try {
        const found: unknown = await frame.evaluate(SECRET_VALUES_SCRIPT);
        if (!Array.isArray(found)) continue;
        for (const value of found) if (typeof value === "string" && value !== "") values.add(value);
      } catch {
        // Cadre disparu ou inaccessible : rien à relever.
      }
    }
    return [...values];
  }

  async screenshot(): Promise<BrowserScreenshot> {
    const image = await this.page.screenshot({
      type: "jpeg",
      quality: SCREENSHOT_QUALITY,
      scale: "css",
    });
    return { data: image.toString("base64"), mediaType: "image/jpeg" };
  }

  async close(): Promise<void> {
    this.closing = true;
    await this.browser.close();
  }
}

/**
 * Valeurs des champs de mot de passe d'un cadre (type `password`, `autocomplete` de mot de passe ou
 * indice du nom, de l'identifiant, du texte indicatif ou du libellé). Écrit en chaîne, comme le
 * relevé des faits (pas d'aides de transpileur dans la page).
 */
const SECRET_VALUES_SCRIPT = `(() => {
  const hint = new RegExp(${JSON.stringify(PASSWORD_HINT.source)}, "i");
  const fields = Array.from(document.querySelectorAll("input, textarea"));
  return fields
    .filter((f) => {
      const type = (f.type || "").toLowerCase();
      if (type === "password") return true;
      if (/(^|\\s)(current|new)-password(\\s|$)/i.test(f.getAttribute("autocomplete") || "")) return true;
      if (["checkbox", "radio", "button", "submit", "reset", "image", "file", "hidden"].includes(type)) return false;
      return [f.getAttribute("name"), f.id, f.getAttribute("placeholder"), f.getAttribute("aria-label")]
        .some((v) => v && hint.test(v));
    })
    .map((f) => f.value)
    .filter((v) => typeof v === "string" && v !== "");
})()`;

/**
 * Remplace par `•••` la valeur des champs de saisie dont la valeur est secrète. Le snapshot écrit
 * `textbox "nom" [ref=e2]: valeur` : la partie après `]:` est masquée.
 */
export function maskSecrets(snapshot: string, secrets: readonly string[]): string {
  if (secrets.length === 0) return snapshot;
  return snapshot
    .split("\n")
    .map((line) => {
      const match = /^(\s*- (?:textbox|searchbox|combobox|spinbutton)\b.*\]):\s(.*)$/.exec(line);
      if (!match) return line;
      const tail = match[2]!;
      return secrets.some((secret) => tail.includes(secret)) ? `${match[1]}: •••` : line;
    })
    .join("\n");
}

/** Relevé de la page (non fiable) ramené à la forme du domaine : types vérifiés, `undefined` écartés. */
function normalizeFacts(raw: ElementFacts): ElementFacts {
  const text = (value: unknown): string | undefined =>
    typeof value === "string" && value !== "" ? value : undefined;
  const type = text(raw.type);
  const autocomplete = text(raw.autocomplete);
  const href = text(raw.href);
  const role = text(raw.role);
  const name = text(raw.name);
  const htmlName = text(raw.htmlName);
  const id = text(raw.id);
  const placeholder = text(raw.placeholder);
  const formAction = text(raw.formAction);
  const formMethod = text(raw.formMethod);
  return {
    tag: typeof raw.tag === "string" ? raw.tag.toLowerCase() : "",
    ...(type === undefined ? {} : { type }),
    ...(autocomplete === undefined ? {} : { autocomplete }),
    inForm: raw.inForm === true,
    download: raw.download === true,
    ...(href === undefined ? {} : { href }),
    ...(role === undefined ? {} : { role }),
    ...(name === undefined ? {} : { name }),
    ...(htmlName === undefined ? {} : { htmlName }),
    ...(id === undefined ? {} : { id }),
    ...(placeholder === undefined ? {} : { placeholder }),
    ...(formAction === undefined ? {} : { formAction }),
    ...(formMethod === undefined ? {} : { formMethod: formMethod.toLowerCase() }),
  };
}
