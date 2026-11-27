import type { PermissionRequest } from "@/features/agent-sessions/domain/session-events";

/** Qui demande : l'agent (nom, métier, bureau, initiale, couleur). */
export interface Requester {
  readonly name: string;
  readonly role: string;
  readonly officeName: string;
  readonly initial: string;
  readonly color: string;
}

export type PermissionKind = "command" | "file" | "site" | "other";

/** Ce que la fenêtre affiche pour une demande : tout est du texte brut, déjà en mots simples. */
export interface PermissionView {
  readonly who: Requester;
  readonly kind: PermissionKind;
  readonly action: string;
  readonly headline: string;
  readonly detail: string;
  readonly before?: string;
  readonly after?: string;
  /** Précision courte sous le détail (cellule d'un carnet, nombre de modifications). */
  readonly extra?: string;
  readonly risk: string;
  /** « Détail incomplet » quand une partie a été omise, sinon `null`. */
  readonly incomplete: string | null;
  readonly countdown: string;
  readonly position: string;
}

const FILE_TOOLS = ["Edit", "Write", "MultiEdit", "NotebookEdit"];
const SITE_TOOLS = ["WebFetch", "WebSearch"];

const CATEGORIES: Record<PermissionKind, { action: string; verb: string; risk: string }> = {
  command: {
    action: "Lancer une commande dans votre projet",
    verb: "lancer une commande",
    risk: "Une commande peut lire et modifier les fichiers du projet. Vérifiez qu'elle correspond à ce que vous attendez.",
  },
  file: {
    action: "Modifier un fichier de votre projet",
    verb: "modifier un fichier",
    risk: "Le fichier sera changé sur votre ordinateur. Vérifiez le nom du fichier et son contenu.",
  },
  site: {
    action: "Consulter un site",
    verb: "consulter un site",
    risk: "Une recherche ou une page web peut envoyer une partie de votre demande sur Internet.",
  },
  other: {
    action: "Faire une action dans votre projet",
    verb: "faire une action",
    risk: "Cette action n'est pas classée : lisez le détail avant de répondre.",
  },
};

function kindOf(tool: string): PermissionKind {
  if (tool === "Bash") return "command";
  if (FILE_TOOLS.includes(tool)) return "file";
  if (SITE_TOOLS.includes(tool)) return "site";
  return "other";
}

/** Première chaîne non vide parmi les champs demandés de l'entrée (qui peut être n'importe quoi). */
function field(input: unknown, ...names: string[]): string | undefined {
  if (typeof input !== "object" || input === null) return undefined;
  const record = input as Record<string, unknown>;
  for (const name of names) {
    const value = record[name];
    if (typeof value === "string" && value !== "") return value;
  }
  return undefined;
}

const FIELDS: Record<PermissionKind, string[]> = {
  command: ["command"],
  file: ["file_path", "notebook_path", "path"],
  site: ["url", "query"],
  other: [],
};

const LIMIT = 500;

function clamp(text: string): string {
  return text.length <= LIMIT ? text : `${text.slice(0, LIMIT - 1)}…`;
}

/** Entrée brute en texte, bornée (dernier recours quand aucun champ connu n'est présent). */
function rawInput(input: unknown): string | undefined {
  if (typeof input !== "object" || input === null || Object.keys(input).length === 0) {
    return undefined;
  }
  try {
    return clamp(JSON.stringify(input));
  } catch {
    return undefined;
  }
}

interface FileChange {
  before?: string;
  after?: string;
  extra?: string;
}

/** Ce qui change dans le fichier : Edit/Write, carnet (NotebookEdit) ou plusieurs modifications. */
function fileChange(tool: string, input: unknown): FileChange {
  if (tool === "NotebookEdit") {
    const cell = field(input, "cell_id");
    const mode = field(input, "edit_mode");
    const parts = [cell && `Cellule ${cell}`, mode && `mode ${mode}`].filter(Boolean);
    const source = field(input, "new_source");
    return {
      after: source === undefined ? undefined : clamp(source),
      extra: parts.length > 0 ? parts.join(" · ") : undefined,
    };
  }
  if (tool === "MultiEdit") {
    const edits = (input as { edits?: unknown } | null)?.edits;
    if (Array.isArray(edits) && edits.length > 0) {
      const first = edits[0] as unknown;
      const old = field(first, "old_string");
      const next = field(first, "new_string");
      return {
        before: old === undefined ? undefined : clamp(old),
        after: next === undefined ? undefined : clamp(next),
        extra:
          edits.length === 1
            ? "1 modification dans ce fichier"
            : `${edits.length} modifications dans ce fichier (la première est montrée)`,
      };
    }
  }
  const old = field(input, "old_string");
  const next = field(input, "new_string");
  return {
    before: old === undefined ? undefined : clamp(old),
    after: next === undefined ? undefined : clamp(next),
  };
}

/** Compte à rebours « m:ss » (arrondi à la seconde supérieure, jamais négatif). */
function countdown(expiresAt: number, now: number): string {
  const seconds = Math.max(0, Math.ceil((expiresAt - now) / 1000));
  const rest = String(seconds % 60).padStart(2, "0");
  return `Sans réponse, refusée dans ${Math.floor(seconds / 60)}:${rest}`;
}

/** Modèle de vue d'une demande (fonction pure). `index` part de 0 ; `now` en ms epoch. */
export function permissionView(args: {
  request: PermissionRequest;
  requester: Requester;
  now: number;
  index: number;
  total: number;
}): PermissionView {
  const { request, requester, now, index, total } = args;
  const kind = kindOf(request.tool);
  const category = CATEGORIES[kind];
  const change = kind === "file" ? fileChange(request.tool, request.input) : {};
  return {
    who: requester,
    kind,
    action: category.action,
    headline: `${requester.name} aimerait ${category.verb}`,
    detail:
      field(request.input, ...FIELDS[kind]) ??
      request.detail ??
      rawInput(request.input) ??
      request.title,
    ...change,
    risk: category.risk,
    incomplete: request.truncated ? "Détail incomplet" : null,
    countdown: countdown(request.expiresAt, now),
    position: `Demande ${index + 1} sur ${total}`,
  };
}
