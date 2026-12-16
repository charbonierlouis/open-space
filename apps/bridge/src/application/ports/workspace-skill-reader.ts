import type { SkillFolderFacts } from "../../domain/workspace/skill-discovery";

/**
 * Accès au disque pour la découverte des skills de l'espace de travail (#209). **Synchrone**
 * (comme `WorkspaceFileSystem`) : la découverte précède le lancement de la session. L'adapter relève
 * des faits ; la décision est au domaine (`judgeSkillFolder`).
 */
export interface WorkspaceSkillReader {
  /** Chemin réel (liens suivis) ; `null` s'il n'existe pas ou n'est pas résoluble. */
  realPath(path: string): string | null;
  /** Noms des entrées d'un dossier `.claude/skills` (réel), triés ; `null` s'il est illisible. */
  listFolders(skillsDirectory: string): string[] | null;
  /**
   * Faits sur le dossier `folder` d'une skill (chemin sous un `.claude/skills` réel). `root` : racine
   * réelle de l'espace de travail, pour détecter les éléments qui en sortent.
   */
  inspect(folder: string, root: string): SkillFolderFacts;
}
