import type { Id } from "@open-space/shared/domain";

/**
 * Port : mémoire de cet appareil des entreprises dont la fenêtre « Votre entreprise est prête » a
 * déjà été montrée. Ne lève jamais : un stockage indisponible se rabat sur la mémoire.
 */
export interface WelcomeMemory {
  wasAnnounced(companyId: Id): boolean;
  markAnnounced(companyId: Id): void;
}
