/**
 * Liste d'autorisation locale des outils : pour chaque identifiant, l'empreinte EXACTE que
 * l'utilisateur a approuvée dans le terminal du bridge. Une référence modifiée a une autre empreinte
 * et n'est donc plus autorisée. Écrit uniquement après un accord local, jamais sur ordre du web.
 */
export interface ToolApprovalRegistry {
  /** Empreinte autorisée pour cet identifiant, `undefined` si aucune. */
  approvedFingerprint(toolId: string): string | undefined;
  /** Autorise cette empreinte pour l'identifiant (remplace la précédente). Peut lever (disque). */
  approve(toolId: string, fingerprint: string): void;
}
