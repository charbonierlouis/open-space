import type { LinkTarget, ListedEntry } from "../../domain/workspace/project-listing";

/** Nature et taille d'une entrée du disque (liens suivis). */
export interface FileStat {
  kind: "file" | "directory" | "other";
  /** Taille en octets. */
  size: number;
}

/** Lecture d'un fichier régulier, bornée en taille. */
export type FileReadResult =
  | { ok: true; bytes: Buffer }
  | {
      ok: false;
      reason: "not_found" | "not_a_file" | "too_large" | "unreadable";
      /** Taille du fichier, connue pour `too_large`. */
      size?: number;
    };

/**
 * Accès au disque pour l'espace de travail. **Synchrone** volontairement : la vérification d'un
 * dossier de travail et la réservation du slot de session doivent rester atomiques.
 */
export interface WorkspaceFileSystem {
  /** Chemin réel (liens symboliques suivis) ; `null` s'il n'existe pas ou n'est pas résoluble. */
  realPath(path: string): string | null;
  /**
   * Comme `realPath`, mais avec les noms tels qu'écrits sur le disque : sous Windows, `realPath`
   * garde un nom abrégé « 8.3 » (`ENV~1` pour `.env`), qui échapperait aux règles sur les noms.
   */
  canonicalPath(path: string): string | null;
  /**
   * Chemin réel visé par `target` (relatif à `cwd`, éventuellement inexistant) : `realpath` de
   * l'ancêtre existant le plus proche, puis reste du chemin rajouté. `null` si le chemin contient
   * un octet nul ou traverse un lien symbolique pendant (l'écriture créerait le fichier à sa cible).
   */
  resolveTarget(cwd: string, target: string): string | null;
  /** Vrai si le chemin existe et est un dossier. */
  isDirectory(path: string): boolean;
  /** Crée le dossier (et ses parents) s'il n'existe pas ; lève une erreur en cas d'échec. */
  ensureDirectory(path: string): void;
  /**
   * Entrées **directes** d'un dossier (sans récursion), au plus `limit` ; `complete` est faux s'il
   * en reste. Un lien n'est **pas** résolu (coût) : voir `resolveLink`. `null` si le dossier est
   * absent ou illisible.
   */
  listEntries(path: string, limit: number): { entries: ListedEntry[]; complete: boolean } | null;
  /** Résout le lien `name` du dossier `directory` : chemin réel et nature de la cible. */
  resolveLink(directory: string, name: string): LinkTarget;
  /** Nature et taille de l'entrée (liens suivis) ; `null` si elle n'existe pas ou est illisible. */
  stat(path: string): FileStat | null;
  /**
   * Lit un fichier régulier d'au plus `maxBytes` octets, en une fois. `path` est un chemin RÉEL (déjà
   * résolu) : l'adapter ne suit pas de lien final, ouvre sans bloquer et vérifie sur le descripteur
   * ouvert (`fstat`, identité `ino`/`dev`) que c'est bien le fichier régulier examiné, sinon `unreadable`.
   */
  readFile(path: string, maxBytes: number): FileReadResult;
}
