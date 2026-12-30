import path from "node:path";
import {
  isAgentChatTool,
  isForbiddenChatSegment,
  restrictGrepInput,
} from "../domain/agent-chat/read-only-policy";
import { fileToolTargets } from "../domain/permissions/tool-catalog";
import { isInside, pathSegments } from "../domain/workspace/path-segments";
import { checkConfinement } from "./guard-tool-use";
import type { WorkspaceFileSystem } from "./ports/workspace-file-system";

export type AgentChatDecision =
  { allowed: true; input: Record<string, unknown> } | { allowed: false; reason: string };

export interface AgentChatGuard {
  /** Juge un appel d'outil ; autorisé, `input` est celui à exécuter. */
  decide(tool: string, input: unknown): AgentChatDecision;
  /** Parmi les fichiers trouvés par une recherche, ceux que le modèle a le droit de voir. */
  visibleFiles(files: readonly string[]): string[];
}

/** Nombre maximal de fichiers rendus par une recherche, après filtrage. */
const MAX_SEARCH_RESULTS = 250;

const refused = (reason: string): AgentChatDecision => ({ allowed: false, reason });

/**
 * Garde d'une discussion avec un agent : liste fermée d'outils de lecture, confinement au dossier
 * du bureau, chemins sensibles refusés (chemin demandé ET chemin réel). Ne dépend d'aucun droit de
 * l'agent et ne demande jamais rien à l'utilisateur.
 */
export function createAgentChatGuard(fs: WorkspaceFileSystem, cwd: string): AgentChatGuard {
  /** Chemin réel autorisé, ou `null`. */
  const allowedPath = (target: string): string | null => {
    const root = fs.realPath(cwd);
    const real = fs.resolveTarget(cwd, target);
    if (root === null || real === null || !isInside(root, real, path.sep)) return null;
    // Les règles sur les noms se jugent sur les noms longs : un fichier introuvable est refusé.
    const longRoot = fs.canonicalPath(root);
    const longReal = fs.canonicalPath(real);
    if (longRoot === null || longReal === null || !isInside(longRoot, longReal, path.sep)) {
      return null;
    }
    const requested = path.relative(cwd, path.resolve(cwd, target));
    const forbidden = [path.relative(longRoot, longReal), requested].some((relative) =>
      pathSegments(relative, path.sep)
        .flatMap((segment) => pathSegments(segment, "/"))
        .some(isForbiddenChatSegment),
    );
    return forbidden ? null : real;
  };

  return {
    decide(tool, input) {
      if (!isAgentChatTool(tool)) return refused("outil indisponible pendant une discussion");
      const targets = fileToolTargets(tool, input);
      if (!targets || typeof input !== "object" || input === null) return refused("appel invalide");
      if (targets.missingRequired) return refused("appel invalide");
      if (checkConfinement(fs, { cwd }, tool, input)) return refused("hors du dossier du bureau");
      const record = input as Record<string, unknown>;
      if (tool !== "Read" && typeof record.pattern !== "string") return refused("appel invalide");

      const [entry] = targets.entries;
      const field = tool === "Read" ? "file_path" : "path";
      const real = allowedPath(entry?.kind === "path" ? entry.value : ".");
      if (real === null) return refused("fichier protégé ou introuvable");

      const restricted = tool === "Grep" ? restrictGrepInput(record) : record;
      return { allowed: true, input: entry ? { ...restricted, [field]: real } : restricted };
    },

    visibleFiles(files) {
      return (
        files
          // Un nom qui ne désigne rien est écarté : dans le doute, on ne montre pas.
          .filter((file) => allowedPath(file) !== null)
          .slice(0, MAX_SEARCH_RESULTS)
      );
    },
  };
}
