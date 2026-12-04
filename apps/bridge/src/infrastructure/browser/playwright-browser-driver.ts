import { chromium, type Browser, type BrowserContext, type Page } from "playwright-core";
import type {
  BrowserDriver,
  BrowserLaunchOptions,
  BrowserPage,
  BrowserScreenshot,
} from "../../application/ports/browser-driver";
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
const SCREENSHOT_QUALITY = 60;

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
      headless: true,
      timeout: LAUNCH_TIMEOUT_MS,
      // Le bac à sable de Chromium est gardé, sauf pour root (conteneurs) où il ne démarre pas.
      chromiumSandbox: typeof process.getuid === "function" ? process.getuid() !== 0 : true,
      args: ["--disable-extensions"],
    });
    this.open.add(browser);
    browser.on("disconnected", () => this.open.delete(browser));
    try {
      const context = await browser.newContext({
        viewport: VIEWPORT,
        acceptDownloads: false,
        permissions: [],
        serviceWorkers: "block",
      });
      context.setDefaultTimeout(ACTION_TIMEOUT_MS);
      context.setDefaultNavigationTimeout(NAVIGATION_TIMEOUT_MS);
      const approvedHosts = new Set<string>();
      const policy =
        options.allowedDomains === undefined ? {} : { allowedDomains: options.allowedDomains };
      // Filet : une navigation de premier niveau hors liste (déclenchée par la page, une redirection
      // ou un script) n'aboutit jamais ; `navigate` passe par l'approbation de l'hôte demandé.
      // Posé avant l'ouverture de la page, et attendu.
      await context.route("**/*", (route) => {
        const request = route.request();
        if (request.isNavigationRequest() && request.frame().parentFrame() === null) {
          if (!isNavigationAllowed(policy, approvedHosts, request.url())) {
            return route.abort("blockedbyclient");
          }
        }
        return route.continue();
      });
      const page = await context.newPage();
      return new PlaywrightPage(browser, context, page, approvedHosts);
    } catch (err) {
      await browser.close().catch(() => {});
      throw err;
    }
  }
}

class PlaywrightPage implements BrowserPage {
  private submissionAllowed = false;
  private closing = false;
  private readonly notices: string[] = [];

  constructor(
    private readonly browser: Browser,
    context: BrowserContext,
    private readonly page: Page,
    private readonly approvedHosts: Set<string>,
  ) {
    page.on("dialog", (dialog) => void dialog.dismiss().catch(() => {}));
    page.on("download", (download) => void download.cancel().catch(() => {}));
    // Sélecteur de fichier ignoré : aucun fichier n'est jamais choisi.
    page.on("filechooser", (chooser) => void chooser.setFiles([]).catch(() => {}));
    // Un onglet ouvert par la page n'est ni vu ni piloté : fermé aussitôt.
    context.on("page", (other) => {
      if (other !== page) void other.close().catch(() => {});
    });
  }

  currentUrl(): string {
    return this.page.url();
  }

  async navigate(url: string): Promise<void> {
    try {
      this.approvedHosts.add(new URL(url).hostname.toLowerCase());
    } catch {
      // Adresse illisible : `goto` refusera.
    }
    await this.page.goto(url, { waitUntil: "domcontentloaded" });
  }

  allowNavigationTo(url: string): void {
    try {
      this.approvedHosts.add(new URL(url).hostname.toLowerCase());
    } catch {
      // Sans hôte lisible, rien à autoriser.
    }
  }

  allowNextSubmission(): void {
    this.submissionAllowed = true;
  }

  async focus(ref: string): Promise<void> {
    await this.page.getByRef(ref).focus();
  }

  onClosed(listener: () => void): void {
    this.browser.on("disconnected", () => {
      if (!this.closing) listener();
    });
  }

  takeNotices(): string[] {
    const notices = [...this.notices];
    this.notices.length = 0;
    return notices;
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
    await this.page.getByRef(ref).click();
  }

  async type(ref: string, text: string, submit: boolean): Promise<void> {
    const locator = this.page.getByRef(ref);
    await locator.fill(text);
    if (submit) await locator.press("Enter");
  }

  snapshot(): Promise<string> {
    return this.page.ariaSnapshot({ mode: "ai" });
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

/** Relevé de la page (non fiable) ramené à la forme du domaine : types vérifiés, `undefined` écartés. */
function normalizeFacts(raw: ElementFacts): ElementFacts {
  const text = (value: unknown): string | undefined =>
    typeof value === "string" && value !== "" ? value : undefined;
  const type = text(raw.type);
  const autocomplete = text(raw.autocomplete);
  const href = text(raw.href);
  const role = text(raw.role);
  const name = text(raw.name);
  return {
    tag: typeof raw.tag === "string" ? raw.tag.toLowerCase() : "",
    ...(type === undefined ? {} : { type }),
    ...(autocomplete === undefined ? {} : { autocomplete }),
    inForm: raw.inForm === true,
    download: raw.download === true,
    ...(href === undefined ? {} : { href }),
    ...(role === undefined ? {} : { role }),
    ...(name === undefined ? {} : { name }),
  };
}
