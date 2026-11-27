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
  return {
    who: requester,
    kind,
    action: category.action,
    headline: `${requester.name} aimerait ${category.verb}`,
    detail: field(request.input, ...FIELDS[kind]) ?? request.detail ?? request.title,
    before: kind === "file" ? field(request.input, "old_string") : undefined,
    after: kind === "file" ? field(request.input, "new_string") : undefined,
    risk: category.risk,
    incomplete: request.truncated ? "Détail incomplet" : null,
    countdown: countdown(request.expiresAt, now),
    position: `Demande ${index + 1} sur ${total}`,
  };
}
