import {
  CLEAR_STORED_CREDENTIAL_INPUT,
  environmentCredential,
  headerCredential,
  MAX_CLIENT_ID_LENGTH,
  MAX_ENVIRONMENT_VARIABLES,
  preregisteredOAuthClient,
  type Credential,
} from "open-space-bridge/consent";
import { z } from "zod";
import type {
  ConsentAnswer,
  ConsentOAuthClient,
  ConsentPresenter,
  ConsentPrompt,
} from "../application/ports/consent-presenter";
import { CONSENT_CHANNELS } from "./consent-channels";

/**
 * Politique de sécurité de contenu de la page d'accord : rien n'est chargé hors des fichiers locaux
 * (script et feuille de style du même dossier), aucun script en ligne, aucune connexion.
 */
export const CONSENT_CSP =
  "default-src 'none'; script-src 'self'; style-src 'self'; base-uri 'none'; form-action 'none'";

/** Saisies invalides tolérées avant d'abandonner la demande (comme le terminal). */
const MAX_ATTEMPTS = 3;
/**
 * Délai pendant lequel « Autoriser » est ignoré après l'affichage de la fenêtre et après chaque retour
 * du focus : un clic parti avant que l'utilisateur ait vu la demande (fenêtre qui surgit sous le
 * curseur) ne doit pas valoir accord. Équivalent des 300 ms de saisie ignorées du terminal.
 */
export const CLICK_GUARD_MS = 700;
const MAX_FIELD = 16_384;
const MAX_NAME = 256;

/** Sous-ensemble de `BrowserWindowConstructorOptions` utilisé ici. */
export interface ConsentWindowOptions {
  title: string;
  width: number;
  height: number;
  show: false;
  resizable: false;
  minimizable: false;
  maximizable: false;
  fullscreenable: false;
  alwaysOnTop: true;
  autoHideMenuBar: true;
  webPreferences: {
    sandbox: true;
    contextIsolation: true;
    nodeIntegration: false;
    webviewTag: false;
    devTools: false;
    spellcheck: false;
    preload: string;
    partition: string;
  };
}

export interface ConsentWebContentsLike {
  on(event: "will-navigate" | "will-attach-webview", listener: (e: PreventableEvent) => void): void;
  on(event: "render-process-gone", listener: () => void): void;
  on(
    event: "before-input-event",
    listener: (e: PreventableEvent, input: { type: string; key: string }) => void,
  ): void;
  setWindowOpenHandler(handler: () => { action: "deny" }): void;
  readonly session: {
    setPermissionCheckHandler(handler: () => boolean): void;
    setPermissionRequestHandler(
      handler: (
        webContents: unknown,
        permission: string,
        callback: (granted: boolean) => void,
      ) => void,
    ): void;
  };
}
interface PreventableEvent {
  preventDefault(): void;
}

export interface ConsentWindowLike {
  readonly webContents: ConsentWebContentsLike;
  loadFile(file: string): Promise<void>;
  once(event: "ready-to-show", listener: () => void): void;
  on(event: "closed" | "focus", listener: () => void): void;
  show(): void;
  focus(): void;
  destroy(): void;
  isDestroyed(): boolean;
}

/** Ce qu'on utilise d'`ipcMain`. */
export interface IpcMainLike {
  handle(
    channel: string,
    listener: (event: { sender: unknown }, ...args: unknown[]) => unknown,
  ): void;
  removeHandler(channel: string): void;
  on(channel: string, listener: (event: { sender: unknown }) => void): void;
  removeListener(channel: string, listener: (event: { sender: unknown }) => void): void;
}

export interface ElectronConsentWindowDeps {
  createWindow(options: ConsentWindowOptions): ConsentWindowLike;
  ipc: IpcMainLike;
  /** Page locale embarquée dans le build. */
  htmlPath: string;
  /** Préchargement minimal (`consent-preload.cjs`). */
  preloadPath: string;
  /** Amène l'application au premier plan (macOS : `app.focus({ steal: true })`). */
  activate(): void;
  /** Horloge (ms) ; `Date.now` par défaut, réglable pour les tests. */
  now?: () => number;
}

const secret = z.string().max(MAX_FIELD);
const keyInput = z.strictObject({ header: z.string().max(MAX_NAME), key: secret });
const environmentInput = z.strictObject({
  variables: z.array(z.tuple([z.string().max(MAX_NAME), secret])).max(MAX_ENVIRONMENT_VARIABLES),
});

const oauthClientInput = z.strictObject({
  clientId: z.string().max(MAX_CLIENT_ID_LENGTH),
  clientSecret: secret,
});

const noInput = z.strictObject({});

/** Hauteur de la fenêtre selon ce qu'elle collecte. */
const WINDOW_HEIGHTS: Record<ConsentPrompt["collects"], number> = {
  none: 400,
  access_key: 540,
  environment: 640,
  oauth_client: 560,
};

const REFUSED: ConsentAnswer = { approved: false };
const INVALID = { ok: false, message: "Saisie invalide." } as const;

/**
 * Accord local par petite fenêtre dédiée, pour toutes les demandes : accord seul, ou saisie d'une clé
 * d'accès ou de variables secrètes (une boîte native ne permet aucune saisie, et `showMessageBox` ne
 * peut pas être fermée par programme : essai réel, la boîte survivait à la destruction de sa
 * fenêtre parente sous Linux, alors que la demande avait expiré). Durcie : bac à sable, isolation du
 * contexte, aucune intégration de Node, sécurité web par défaut, session éphémère, préchargement
 * minimal, page locale à CSP stricte, navigation, nouvelles fenêtres et permissions refusées. Le texte
 * de la demande est inséré par la page avec `textContent`. « Refuser » est la réponse par défaut :
 * bouton, Échap, fermeture de la fenêtre, délai dépassé ou arrêt (`signal`). Les saisies sont validées
 * avec les règles du domaine du bridge (jamais reprises dans un message) ; trois saisies invalides
 * abandonnent la demande. Le secret ne transite que par le retour de `present` : jamais journalisé.
 */
export class ElectronConsentWindow implements ConsentPresenter {
  constructor(private readonly deps: ElectronConsentWindowDeps) {}

  present(prompt: ConsentPrompt, signal: AbortSignal): Promise<ConsentAnswer> {
    if (signal.aborted) return Promise.resolve(REFUSED);
    const { ipc, htmlPath, preloadPath } = this.deps;
    this.deps.activate();
    const window = this.deps.createWindow({
      title: "Open Space — accord local",
      width: 560,
      height: WINDOW_HEIGHTS[prompt.collects],
      show: false,
      resizable: false,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      alwaysOnTop: true,
      autoHideMenuBar: true,
      webPreferences: {
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        webviewTag: false,
        devTools: false,
        spellcheck: false,
        preload: preloadPath,
        // Sans préfixe « persist: » : session en mémoire, jamais écrite sur le disque.
        partition: "open-space-consent",
      },
    });
    const contents = window.webContents;

    return new Promise<ConsentAnswer>((resolve, reject) => {
      let settled = false;
      let invalid = 0;
      const now = this.deps.now ?? Date.now;
      // « Autoriser » n'est pris en compte qu'à partir de cet instant (jamais avant l'affichage).
      let unlockAt = Number.POSITIVE_INFINITY;

      const fromThisWindow = (event: { sender: unknown }) => event.sender === contents;
      const onCancel = (event: { sender: unknown }) => {
        if (fromThisWindow(event)) finish(REFUSED);
      };
      const onAbort = () => finish(REFUSED);

      const finish = (answer: ConsentAnswer | Error) => {
        if (settled) return;
        settled = true;
        ipc.removeHandler(CONSENT_CHANNELS.load);
        ipc.removeHandler(CONSENT_CHANNELS.submit);
        ipc.removeListener(CONSENT_CHANNELS.cancel, onCancel);
        signal.removeEventListener("abort", onAbort);
        if (!window.isDestroyed()) window.destroy();
        if (answer instanceof Error) reject(answer);
        else resolve(answer);
      };

      ipc.handle(CONSENT_CHANNELS.load, (event) =>
        fromThisWindow(event)
          ? {
              title: prompt.title,
              lines: prompt.lines,
              warnings: prompt.warnings,
              collects: prompt.collects,
              question: prompt.question,
              storedCredential: prompt.storedCredential,
              maxVariables: MAX_ENVIRONMENT_VARIABLES,
            }
          : null,
      );
      ipc.handle(CONSENT_CHANNELS.submit, (event, input) => {
        if (!fromThisWindow(event) || settled) return { ok: false };
        // Clic anticipé : ignoré, sans compter comme une saisie invalide.
        if (now() < unlockAt) {
          return { ok: false, message: "Patientez un instant avant d'autoriser." };
        }
        const result = credentialFrom(prompt, input);
        if (result.ok) {
          finish(
            result.oauthClient
              ? { approved: true, oauthClient: result.oauthClient }
              : result.credential
                ? { approved: true, credential: result.credential }
                : result.clear
                  ? { approved: true, clearCredential: true }
                  : { approved: true },
          );
          return { ok: true };
        }
        invalid += 1;
        if (invalid >= MAX_ATTEMPTS) finish(REFUSED);
        return { ok: false, message: result.message };
      });
      ipc.on(CONSENT_CHANNELS.cancel, onCancel);

      // Durcissement : la page ne va nulle part et ne demande rien au système.
      contents.on("will-navigate", (event) => event.preventDefault());
      contents.on("will-attach-webview", (event) => event.preventDefault());
      contents.setWindowOpenHandler(() => ({ action: "deny" }));
      contents.session.setPermissionRequestHandler((_webContents, _permission, callback) =>
        callback(false),
      );
      contents.session.setPermissionCheckHandler(() => false);
      contents.on("render-process-gone", () => finish(REFUSED));
      contents.on("before-input-event", (event, input) => {
        if (input.type === "keyDown" && input.key === "Escape") {
          event.preventDefault();
          finish(REFUSED);
        }
      });
      window.on("closed", () => finish(REFUSED));
      window.on("focus", () => {
        unlockAt = now() + CLICK_GUARD_MS;
      });
      window.once("ready-to-show", () => {
        unlockAt = now() + CLICK_GUARD_MS;
        window.show();
        window.focus();
      });
      signal.addEventListener("abort", onAbort, { once: true });
      window.loadFile(htmlPath).catch((error: unknown) => {
        finish(error instanceof Error ? error : new Error("page d'accord introuvable"));
      });
    });
  }
}

type Parsed =
  | { ok: true; credential: Credential | undefined; clear?: true; oauthClient?: ConsentOAuthClient }
  | { ok: false; message: string };

/** Saisie de la page (non fiable) → identifiant, avec les règles du domaine du bridge. */
function credentialFrom(prompt: ConsentPrompt, input: unknown): Parsed {
  if (prompt.collects === "oauth_client") {
    const parsed = oauthClientInput.safeParse(input);
    if (!parsed.success) return INVALID;
    // Mêmes règles que le terminal (domaine du bridge) ; secret vide : client public.
    const result = preregisteredOAuthClient(parsed.data.clientId, parsed.data.clientSecret);
    return result.ok
      ? { ok: true, credential: undefined, oauthClient: result.client }
      : { ok: false, message: result.message };
  }
  if (prompt.collects === "access_key") {
    const parsed = keyInput.safeParse(input);
    if (!parsed.success) return INVALID;
    // Clé vide : accord sans clé (le bridge garde alors la clé déjà rangée, s'il y en a une).
    if (parsed.data.key.trim() === "") return { ok: true, credential: undefined };
    // « - » : suppression de la clé rangée (geste explicite, seulement quand la demande en annonce une).
    if (prompt.storedCredential && parsed.data.key.trim() === CLEAR_STORED_CREDENTIAL_INPUT) {
      return { ok: true, credential: undefined, clear: true };
    }
    return headerCredential(parsed.data.header, parsed.data.key);
  }
  if (prompt.collects === "environment") {
    const parsed = environmentInput.safeParse(input);
    if (!parsed.success) return INVALID;
    const entries = parsed.data.variables
      .map(([name, value]) => [name.trim(), value] as const)
      .filter(([name, value]) => name !== "" || value !== "");
    // Un seul nom « - » sans valeur : suppression de la clé rangée.
    const [only] = entries;
    if (
      prompt.storedCredential &&
      entries.length === 1 &&
      only![0] === CLEAR_STORED_CREDENTIAL_INPUT &&
      only![1] === ""
    ) {
      return { ok: true, credential: undefined, clear: true };
    }
    // Jamais d'écrasement silencieux d'une valeur par une autre.
    if (new Set(entries.map(([name]) => name)).size !== entries.length) {
      return { ok: false, message: "Nom de variable en double." };
    }
    return environmentCredential(entries);
  }
  // Sans saisie : « Autoriser » est un accord sans clé ; la page ne peut rien glisser de plus.
  return noInput.safeParse(input).success ? { ok: true, credential: undefined } : INVALID;
}
