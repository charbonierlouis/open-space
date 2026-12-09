// Modèle du menu de l'icône : pur, sans Electron. L'adapter de la barre de menus le traduit.
import { effectiveWorkspaceRoot, type ShellSettings } from "./shell-settings";
import { claudeLoginCanHelp, formatPairingCode, statusOf, type ShellState } from "./shell-state";

/** Actions que l'utilisateur peut déclencher depuis le menu. */
export type TrayMenuActionId =
  | "open"
  | "chooseWorkspaceRoot"
  | "toggleLaunchAtLogin"
  | "showLogs"
  | "reconnectClaude"
  | "restartBridge"
  | "installUpdate"
  | "quit";

export type TrayMenuEntry =
  | { kind: "label"; text: string }
  | { kind: "action"; id: TrayMenuActionId; text: string; detail?: string }
  | { kind: "checkbox"; id: TrayMenuActionId; text: string; checked: boolean }
  | { kind: "submenu"; text: string; entries: readonly TrayMenuEntry[] }
  | { kind: "separator" };

/** Versions montrées dans « À propos » (#81). */
export interface AboutInfo {
  /** Version de l'application de bureau. */
  appVersion: string;
  /** Version du bridge embarqué. */
  bridgeVersion: string;
  /** Plage du protocole web ↔ bridge parlée par ce build : [`minProtocolVersion`, `protocolVersion`]. */
  protocolVersion: number;
  minProtocolVersion: number;
}

export interface TrayMenuInput {
  state: ShellState;
  settings: ShellSettings;
  /** Dossier Documents de l'utilisateur (racine par défaut). */
  documentsDir: string;
  /** Faux sous Linux : le système n'y gère pas le démarrage à l'ouverture de session. */
  launchAtLoginSupported: boolean;
  about: AboutInfo;
}

/** Longueur maximale d'un message d'erreur dans le menu. */
const MAX_ERROR_LENGTH = 80;

const separator: TrayMenuEntry = { kind: "separator" };

function statusLabel(state: ShellState): string {
  const status = statusOf(state);
  switch (status.kind) {
    case "linked":
      return status.pages > 1 ? `Relié à Open Space (${status.pages} pages)` : "Relié à Open Space";
    case "waiting":
      return "En attente d'Open Space";
    case "claude-session-expired":
      return "Authentification Claude refusée : reconnectez-vous";
    case "claude-signed-out":
      return "Claude n'est pas connecté sur cet ordinateur";
    case "claude-api-key-rejected":
      return "Clé API Claude refusée : vérifiez-la";
    case "error": {
      const message =
        status.message.length > MAX_ERROR_LENGTH
          ? `${status.message.slice(0, MAX_ERROR_LENGTH - 1)}…`
          : status.message;
      return `Erreur : ${message}`;
    }
  }
}

function pairingLabel(state: ShellState): string | null {
  if (state.phase !== "listening") return null;
  if (state.pairingLockedUntil !== null) return "Appairage verrouillé : trop d'essais";
  return state.pairing ? `Code d'appairage : ${formatPairingCode(state.pairing.code)}` : null;
}

/** Entrées du sous-menu « À propos » : versions de l'application, du bridge et du protocole. */
export function aboutEntries(about: AboutInfo): TrayMenuEntry[] {
  const protocol =
    about.minProtocolVersion < about.protocolVersion
      ? `Protocole v${about.protocolVersion} (compatible depuis v${about.minProtocolVersion})`
      : `Protocole v${about.protocolVersion}`;
  return [
    { kind: "label", text: `Open Space ${about.appVersion}` },
    { kind: "label", text: `Bridge ${about.bridgeVersion}` },
    { kind: "label", text: protocol },
  ];
}

/** Construit le menu de l'icône : état, code, actions, réglages, journaux, quitter. */
export function buildTrayMenu(input: TrayMenuInput): TrayMenuEntry[] {
  const { state, settings } = input;
  const menu: TrayMenuEntry[] = [{ kind: "label", text: statusLabel(state) }];
  if (state.updateReady !== null) {
    menu.push({
      kind: "action",
      id: "installUpdate",
      text: "Une mise à jour est prête — redémarrer",
      detail: `Version ${state.updateReady}`,
    });
  }
  const pairing = pairingLabel(state);
  if (pairing) menu.push({ kind: "label", text: pairing });
  menu.push(separator);
  if (claudeLoginCanHelp(state)) {
    menu.push({ kind: "action", id: "reconnectClaude", text: "Se reconnecter à Claude…" });
  }
  if (state.phase === "failed") {
    menu.push({ kind: "action", id: "restartBridge", text: "Redémarrer le bridge" });
  }
  menu.push(
    { kind: "action", id: "open", text: "Ouvrir Open Space" },
    {
      kind: "action",
      id: "chooseWorkspaceRoot",
      text: "Racine des espaces de travail…",
      detail: effectiveWorkspaceRoot(settings, input.documentsDir),
    },
  );
  if (input.launchAtLoginSupported) {
    menu.push({
      kind: "checkbox",
      id: "toggleLaunchAtLogin",
      text: "Démarrer à l'ouverture de session",
      checked: settings.launchAtLogin,
    });
  }
  menu.push(
    separator,
    { kind: "action", id: "showLogs", text: "Afficher les journaux" },
    { kind: "submenu", text: "À propos d'Open Space", entries: aboutEntries(input.about) },
    separator,
    { kind: "action", id: "quit", text: "Quitter Open Space" },
  );
  return menu;
}
