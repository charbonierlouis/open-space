import type {
  BrowserActionKind,
  BrowserActionOutcome,
  BrowserSensitiveReason,
} from "@open-space/shared/domain";
import { pendingAction, type AgentBrowser, type BrowserAction } from "../domain/browser-session";
import type { PermissionRequest } from "../domain/session-events";

const MAX_DISPLAY_URL = 80;

/** URL lisible : hôte et chemin, sans schéma, requête ni ancre (le texte brut n'est jamais interprété). */
export function displayUrl(url: string): string {
  let text = url;
  try {
    const parsed = new URL(url);
    if (parsed.protocol === "http:" || parsed.protocol === "https:") {
      text = `${parsed.host}${parsed.pathname === "/" ? "" : parsed.pathname.replace(/\/$/, "")}`;
    }
  } catch {
    // Pas une URL : affichée telle quelle.
  }
  return text.length > MAX_DISPLAY_URL ? `${text.slice(0, MAX_DISPLAY_URL - 1)}…` : text;
}

/** Texte alternatif dynamique de la vue (« Navigateur de Rémi : boutique-demo.fr/produit/mug »). */
export function browserAlt(name: string, url: string | undefined): string {
  return url ? `Navigateur de ${name} : ${displayUrl(url)}` : `Navigateur de ${name}`;
}

const siteOf = (url: string): string => {
  try {
    return new URL(url).host || url;
  } catch {
    return url;
  }
};

const KIND_TITLES: Readonly<Record<BrowserActionKind, string>> = {
  navigate: "Ouvre la page",
  click: "Clique",
  type: "Saisit du texte",
  snapshot: "Lit la page",
  screenshot: "Prend une capture",
  download: "Télécharge un fichier",
};
const KIND_REQUESTS: Readonly<Record<BrowserActionKind, string>> = {
  navigate: "Ouvrir la page",
  click: "Clique",
  type: "Saisir du texte",
  snapshot: "Lire la page",
  screenshot: "Prendre une capture",
  download: "Télécharger un fichier",
};
const OUTCOME_LABELS: Readonly<Record<BrowserActionOutcome, string>> = {
  awaiting_permission: "En attente de votre accord",
  done: "Fait",
  failed: "Échec",
  denied: "Refusée",
  refused: "Bloquée",
  stopped: "Interrompue",
};
const RISKS: Readonly<Record<BrowserSensitiveReason, string>> = {
  purchase: "Peut valider un achat",
  form_submit: "Peut envoyer un formulaire",
  download: "Peut télécharger un fichier",
  domain_not_allowed: "Ce site n'est pas dans la liste autorisée",
  file_upload: "Peut envoyer un fichier",
  password_field: "Touche à un mot de passe",
  blocked_url: "Adresse bloquée",
};
const DEFAULT_RISK = "Action sensible";

const pad = (n: number) => String(n).padStart(2, "0");
const clockSeconds = (at: number): string => {
  const date = new Date(at);
  return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
};

export interface BrowserLogLine {
  readonly id: string;
  readonly time: string;
  readonly title: string;
  /** Cible, URL ou message : à afficher en texte brut. */
  readonly detail?: string;
  readonly outcomeLabel: string;
  /** L'action attend l'accord de l'utilisateur : à mettre en évidence. */
  readonly pending: boolean;
}

function logLine(action: BrowserAction): BrowserLogLine {
  const title =
    action.kind === "type" && action.typedLength !== undefined
      ? `${KIND_TITLES.type} (${action.typedLength} ${action.typedLength > 1 ? "caractères" : "caractère"})`
      : KIND_TITLES[action.kind];
  const detail =
    action.message ??
    action.target ??
    (action.kind === "navigate" || action.kind === "download" ? displayUrl(action.url) : undefined);
  return {
    id: action.actionId,
    time: clockSeconds(action.at),
    title,
    ...(detail !== undefined ? { detail } : {}),
    outcomeLabel: OUTCOME_LABELS[action.outcome],
    pending: action.outcome === "awaiting_permission",
  };
}

export interface BrowserApproval {
  readonly requestId: string;
  readonly headline: string;
  readonly action: string;
  readonly site: string;
  readonly risk: string;
  readonly denyLabel: string;
  readonly allowLabel: string;
}

export interface BrowserControls {
  readonly primary: {
    readonly kind: "takeover" | "resume";
    readonly label: string;
    readonly enabled: boolean;
  };
  readonly stop: { readonly label: string; readonly enabled: boolean };
}

export interface BrowserView {
  readonly badge: { readonly label: string; readonly live: boolean };
  readonly url: string | null;
  readonly isolatedLabel: string;
  readonly stateLabel: string;
  readonly alt: string;
  readonly controls: BrowserControls;
  /** Du plus récent au plus ancien. */
  readonly log: readonly BrowserLogLine[];
  readonly approval: BrowserApproval | null;
}

const STOPPED_BADGE = { label: "ARRÊTÉ", live: false } as const;

/** Modèle de vue du navigateur d'un agent ; `null` quand aucun navigateur n'est ouvert. */
export function browserView(input: {
  name: string;
  browser: AgentBrowser;
  permissions: readonly PermissionRequest[];
}): BrowserView | null {
  const { name, browser, permissions } = input;
  if (browser.state === "idle") return null;
  const { state } = browser;
  const stateLabel =
    state === "taken_over"
      ? "Vous avez la main"
      : state === "stopped"
        ? "Navigateur arrêté"
        : state === "starting"
          ? `${name} ouvre le navigateur…`
          : `${name} contrôle le navigateur`;
  const badge =
    state === "stopped"
      ? STOPPED_BADGE
      : state === "starting"
        ? ({ label: "DÉMARRAGE", live: false } as const)
        : ({ label: "EN DIRECT", live: true } as const);
  const open = state !== "stopped";
  const pending = pendingAction(browser);
  const request =
    pending?.requestId !== undefined
      ? permissions.find((known) => known.requestId === pending.requestId)
      : undefined;
  const approval: BrowserApproval | null =
    pending && request
      ? {
          requestId: request.requestId,
          headline: `✋ ${name} demande votre accord`,
          action: pending.target
            ? `${KIND_REQUESTS[pending.kind]} : ${pending.target}`
            : KIND_REQUESTS[pending.kind],
          site: siteOf(pending.url),
          risk: pending.sensitive ? RISKS[pending.sensitive] : DEFAULT_RISK,
          denyLabel: "Refuser",
          allowLabel: "Autoriser une fois",
        }
      : null;
  return {
    badge,
    url: browser.url ? displayUrl(browser.url) : null,
    isolatedLabel: "profil isolé",
    stateLabel,
    alt: browserAlt(name, browser.url),
    controls: {
      primary:
        state === "taken_over"
          ? { kind: "resume", label: "Rendre la main", enabled: true }
          : { kind: "takeover", label: "Prendre la main", enabled: state === "active" },
      stop: { label: "Arrêter", enabled: open },
    },
    log: [...browser.actions].reverse().map(logLine),
    approval,
  };
}

/** Le flux d'images n'est demandé que si la vue est affichée et la page visible (onglet non caché). */
export const browserWatchWanted = (state: { shown: boolean; pageVisible: boolean }): boolean =>
  state.shown && state.pageVisible;

export const stopQuestion = (name: string) => `Arrêter le navigateur de ${name} ?`;
export const stopWarning =
  "L'action en cours est interrompue et le navigateur ne redémarre plus avant la fin de la tâche.";
export const STOP_CONFIRM_LABEL = "Arrêter le navigateur";
export const STOP_CANCEL_LABEL = "Laisser faire";
