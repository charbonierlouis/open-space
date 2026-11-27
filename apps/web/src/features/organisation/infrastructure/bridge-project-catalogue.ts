import { MAX_LISTED_PROJECTS, MAX_PROJECT_NAME_LENGTH } from "@open-space/shared/contracts";
import type { ProjectCatalogue, ProjectListing } from "../application/project-catalogue";
import type { Scheduler } from "../application/task-execution";
import { normalizeWorkingDirectory } from "../domain/working-directory";

/** Message du canal : enveloppe seulement, le contenu est revalidé ici (jamais supposé conforme). */
export interface ChannelMessage {
  readonly type: string;
  readonly [field: string]: unknown;
}

/**
 * Forme structurelle du canal vers le bridge (celui du contexte `bridge-connection`) : déclarée ici
 * pour que les contextes restent étanches ; la composition les raccorde.
 */
export interface ChannelLike {
  subscribe(
    listener: (
      signal:
        { type: "message"; message: ChannelMessage; replayed?: boolean } | { type: "unlinked" },
    ) => void,
  ): () => void;
  post(message: ChannelMessage): boolean;
}

/** Délai (ms) d'attente de `projects.listed` avant de renoncer à la liste. */
export const PROJECT_LIST_TIMEOUT_MS = 5_000;

const UNAVAILABLE: ProjectListing = { status: "unavailable" };

/** Caractère de contrôle (C0, DEL, C1) ou de direction (marques et isolats bidirectionnels). */
function isForbiddenCharacter(code: number): boolean {
  return (
    code <= 0x1f ||
    (code >= 0x7f && code <= 0x9f) ||
    code === 0x200e ||
    code === 0x200f ||
    (code >= 0x202a && code <= 0x202e) ||
    (code >= 0x2066 && code <= 0x2069)
  );
}

/**
 * Un nom de projet est un dossier unique, utilisable tel quel comme dossier de travail : le
 * domaine (`normalizeWorkingDirectory`) doit le rendre inchangé, et il ne désigne pas un chemin. Même filtre que le bridge : ni caché (`.` initial), ni caractère de
 * contrôle ou de direction.
 */
function isProjectName(value: unknown): value is string {
  if (typeof value !== "string" || value.length > MAX_PROJECT_NAME_LENGTH) return false;
  if (value.includes("/") || value.startsWith(".")) return false;
  if ([...value].some((char) => isForbiddenCharacter(char.codePointAt(0)!))) return false;
  const normalized = normalizeWorkingDirectory(value);
  return normalized.ok && normalized.value === value;
}

/** `projects.listed` (DTO non fiable) → liste de projets ; `unavailable` si la forme est illisible. */
function toListing(message: ChannelMessage): ProjectListing {
  if (!Array.isArray(message.projects) || typeof message.truncated !== "boolean") {
    return UNAVAILABLE;
  }
  const names = new Set<string>();
  for (const entry of message.projects as unknown[]) {
    const name =
      typeof entry === "object" && entry !== null ? (entry as { name?: unknown }).name : null;
    if (isProjectName(name)) names.add(name);
  }
  const all = [...names];
  return {
    status: "listed",
    names: all.slice(0, MAX_LISTED_PROJECTS),
    truncated: message.truncated || all.length > MAX_LISTED_PROJECTS,
  };
}

/**
 * Couche anti-corruption : les projets de l'ordinateur, vus à travers le canal vers le bridge
 * (`projects.list` → `projects.listed`). Rend « unavailable » plutôt que d'échouer : ordinateur non
 * relié, liaison perdue, réponse absente au bout de `timeoutMs` ou illisible.
 */
export class BridgeProjectCatalogue implements ProjectCatalogue {
  constructor(
    private readonly channel: ChannelLike,
    private readonly scheduler: Scheduler,
    private readonly timeoutMs: number = PROJECT_LIST_TIMEOUT_MS,
  ) {}

  list(): Promise<ProjectListing> {
    return new Promise((resolve) => {
      let settled = false;
      let unsubscribe: (() => void) | null = null;
      let cancelTimeout: (() => void) | null = null;
      const finish = (listing: ProjectListing) => {
        if (settled) return;
        settled = true;
        unsubscribe?.();
        cancelTimeout?.();
        resolve(listing);
      };
      unsubscribe = this.channel.subscribe((signal) => {
        if (signal.type === "unlinked") return finish(UNAVAILABLE);
        // Un message rejoué est ancien (instantané d'une session précédente) : jamais pour une demande fraîche.
        if (signal.replayed || signal.message.type !== "projects.listed") return;
        finish(toListing(signal.message));
      });
      if (settled) return;
      if (!this.channel.post({ type: "projects.list" })) return finish(UNAVAILABLE);
      cancelTimeout = this.scheduler.schedule(this.timeoutMs, () => finish(UNAVAILABLE));
    });
  }
}
