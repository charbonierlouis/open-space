/**
 * Shared kernel — import des connecteurs de Claude Desktop (#358, protocole v29). Claude Desktop n'est
 * qu'une SOURCE D'IMPORT : Claude Code reste la seule source des connecteurs chargés (#290). Le site
 * demande au bridge de découvrir les serveurs MCP déclarés par Claude Desktop (`connectors.discover_claude_desktop`),
 * puis d'en importer un (`connector.import`) vers Claude Code, après accord LOCAL.
 *
 * Le préfixe `ClaudeDesktop` / `claude_desktop` est obligatoire : « desktop » seul désigne déjà la
 * coque de bureau d'Open Space (`LaunchMode "desktop"`, `apps/desktop`).
 *
 * Ne transite JAMAIS (WebSocket, base, journaux du site) : valeurs `env` / `headers`, NOMS des
 * variables et en-têtes (seul leur nombre), arguments, chemin complet du programme, adresse non
 * nettoyée, chemin du fichier de configuration, empreinte, sortie de la CLI, messages de `JSON.parse`.
 */

/** État de la source d'import (le fichier de configuration de Claude Desktop). */
export type ClaudeDesktopSourceState =
  "ok" | "absent" | "unreadable" | "invalid" | "too_large" | "unsupported_platform";

const CLAUDE_DESKTOP_SOURCE_STATE_RECORD: Record<ClaudeDesktopSourceState, true> = {
  ok: true,
  absent: true,
  unreadable: true,
  invalid: true,
  too_large: true,
  unsupported_platform: true,
};
export const CLAUDE_DESKTOP_SOURCE_STATES = Object.keys(
  CLAUDE_DESKTOP_SOURCE_STATE_RECORD,
) as readonly ClaudeDesktopSourceState[];

/** Transport d'une entrée d'import ; `other` est toujours refusé. */
export type ClaudeDesktopConnectorTransport = "stdio" | "http" | "sse" | "other";

const CLAUDE_DESKTOP_CONNECTOR_TRANSPORT_RECORD: Record<ClaudeDesktopConnectorTransport, true> = {
  stdio: true,
  http: true,
  sse: true,
  other: true,
};
export const CLAUDE_DESKTOP_CONNECTOR_TRANSPORTS = Object.keys(
  CLAUDE_DESKTOP_CONNECTOR_TRANSPORT_RECORD,
) as readonly ClaudeDesktopConnectorTransport[];

/** Pourquoi une entrée n'est pas importable. */
export type ClaudeDesktopConnectorRefusal =
  /** Nom d'origine ou proposé déjà dans Claude Code (sans casse, toutes portées). */
  | "already_in_claude_code"
  /** Une entrée précédente du fichier propose le même nom : seule la première reste importable. */
  | "duplicate_name"
  | "unsupported_transport"
  /** Aucun nom proposable, ou nom réservé (`open-space…`, serveurs internes). */
  | "invalid_name"
  /** Vide, relatif avec séparateur, UNC, contrôle, `.cmd` / `.bat` avec métacaractère, argument non textuel. */
  | "invalid_command"
  | "invalid_url";

const CLAUDE_DESKTOP_CONNECTOR_REFUSAL_RECORD: Record<ClaudeDesktopConnectorRefusal, true> = {
  already_in_claude_code: true,
  duplicate_name: true,
  unsupported_transport: true,
  invalid_name: true,
  invalid_command: true,
  invalid_url: true,
};
export const CLAUDE_DESKTOP_CONNECTOR_REFUSALS = Object.keys(
  CLAUDE_DESKTOP_CONNECTOR_REFUSAL_RECORD,
) as readonly ClaudeDesktopConnectorRefusal[];

/** Pourquoi un import n'a pas eu lieu (`connector.import_failed`). */
export type ClaudeDesktopImportFailureReason =
  | "unknown_entry"
  | "changed"
  | "not_importable"
  | "program_not_found"
  | "already_exists"
  | "declined"
  | "no_local_approval"
  | "binary_not_found"
  | "timeout"
  | "failed";

const CLAUDE_DESKTOP_IMPORT_FAILURE_REASON_RECORD: Record<ClaudeDesktopImportFailureReason, true> =
  {
    unknown_entry: true,
    changed: true,
    not_importable: true,
    program_not_found: true,
    already_exists: true,
    declined: true,
    no_local_approval: true,
    binary_not_found: true,
    timeout: true,
    failed: true,
  };
export const CLAUDE_DESKTOP_IMPORT_FAILURE_REASONS = Object.keys(
  CLAUDE_DESKTOP_IMPORT_FAILURE_REASON_RECORD,
) as readonly ClaudeDesktopImportFailureReason[];

/** Forme d'un identifiant d'entrée : opaque, au moins 128 bits aléatoires en base64url. */
export const CLAUDE_DESKTOP_ENTRY_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;
/** Nombre maximal d'entrées d'une découverte ; au-delà : `truncated`. */
export const MAX_CLAUDE_DESKTOP_CONNECTORS = 200;
/** Plafond du nombre de secrets (variables + en-têtes) annoncé ; le site affiche « 99+ ». */
export const MAX_CLAUDE_DESKTOP_SECRET_COUNT = 99;

interface ClaudeDesktopConnectorBase {
  /** Identifiant opaque (`CLAUDE_DESKTOP_ENTRY_ID_PATTERN`), unique dans la réponse. */
  entryId: string;
  /** Nom dans Claude Desktop, neutralisé et borné ; texte NON fiable côté site. */
  sourceName: string;
  /** Nombre de variables d'environnement et d'en-têtes (jamais leurs noms ni valeurs), plafonné. */
  secretCount: number;
}

/** Entrée importable : `name` (conforme à `TOOL_ID_PATTERN`) est le nom dans Claude Code. */
interface ClaudeDesktopImportable {
  importable: true;
  name: string;
}

/** Entrée refusée ; `name` : nom proposé, quand il en existe un. */
interface ClaudeDesktopRefused {
  importable: false;
  refusal: ClaudeDesktopConnectorRefusal;
  name?: string;
}

/** Serveur de Claude Desktop proposé à l'import : sans aucun secret. */
export type ClaudeDesktopConnectorEntry =
  | (ClaudeDesktopConnectorBase & {
      transport: "stdio";
      /** NOM du programme (dernier segment), jamais le chemin. */
      program?: string;
    } & (ClaudeDesktopImportable | ClaudeDesktopRefused))
  | (ClaudeDesktopConnectorBase & {
      transport: "http" | "sse";
      /** Adresse nettoyée. */
      url?: string;
    } & (ClaudeDesktopImportable | ClaudeDesktopRefused))
  | (ClaudeDesktopConnectorBase & {
      transport: "other";
      importable: false;
      refusal: "unsupported_transport";
      name?: string;
    });
