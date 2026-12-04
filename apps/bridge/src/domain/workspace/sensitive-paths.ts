import { SENSITIVE_FILE_PATTERNS, SENSITIVE_PATH_SEGMENTS } from "@open-space/shared/domain";

/**
 * Vrai si le segment (nom de dossier ou de fichier) est sensible : dossier de secrets (`.git`,
 * `.ssh`…) ou nom de fichier d'identifiants, de clé ou d'environnement (`.env*`, `*.pem`, `id_rsa`…).
 * Règles du shared kernel, appliquées à chaque segment (un fichier ordinaire dans un dossier
 * sensible est donc sensible).
 */
export function isSensitiveSegment(segment: string): boolean {
  const lower = segment.toLowerCase();
  if (SENSITIVE_PATH_SEGMENTS.includes(lower)) return true;
  return SENSITIVE_FILE_PATTERNS.some((pattern) => pattern.test(segment));
}

/** Vrai si l'un des segments du chemin (relatif au projet) est sensible. */
export function isSensitivePath(segments: readonly string[]): boolean {
  return segments.some(isSensitiveSegment);
}
