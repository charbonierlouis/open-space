import type { Id } from "@open-space/shared/domain";
import type { Company } from "@/features/organisation/domain/company";
import type {
  CompanyRepository,
  CompanyTransaction,
  CompanyUnitOfWork,
} from "@/features/organisation/application/ports";

/**
 * Faux en mémoire de l'unité de travail des entreprises. Comme Postgres : lectures sur l'état
 * validé, verrou de résolution (`lockResolution`) tenu jusqu'à la fin de la transaction et qui
 * relit l'état validé une fois obtenu, annulation si le travail lève une erreur, unicité du
 * propriétaire.
 */
export class InMemoryCompanyUnitOfWork implements CompanyUnitOfWork {
  private committed = new Map<Id, Company>();
  private resolutionTail: Promise<void> = Promise.resolve();
  /** Nombre de verrous de résolution pris (la voie rapide d'une reconnexion n'en prend aucun). */
  locksTaken = 0;

  async run<T>(work: (tx: CompanyTransaction) => Promise<T>): Promise<T> {
    let draft = new Map(this.committed);
    let release: (() => void) | undefined;
    const companies: CompanyRepository = {
      get: async (id) => draft.get(id) ?? null,
      findByOwner: async (userId) =>
        [...draft.values()].find((c) => c.ownerUserId === userId) ?? null,
      count: async () => draft.size,
      findUnowned: async () => [...draft.values()].find((c) => c.ownerUserId === null) ?? null,
      lockResolution: async () => {
        if (release) return;
        const previous = this.resolutionTail;
        this.resolutionTail = new Promise<void>((resolve) => {
          release = resolve;
        });
        this.locksTaken += 1;
        await previous;
        draft = new Map(this.committed);
      },
      save: async (company) => {
        const clash = [...draft.values()].some(
          (c) =>
            c.id !== company.id &&
            company.ownerUserId !== null &&
            c.ownerUserId === company.ownerUserId,
        );
        if (clash) throw new Error("Contrainte d'unicité : ce propriétaire a déjà une entreprise.");
        draft.set(company.id, company);
      },
    };
    try {
      const value = await work({ companies });
      this.committed = draft;
      return value;
    } finally {
      release?.();
    }
  }

  /** Enregistre directement des entreprises (hors cas d'usage). */
  put(...companies: Company[]): void {
    for (const company of companies) this.committed.set(company.id, company);
  }

  snapshot(): Company[] {
    return [...this.committed.values()];
  }
}
