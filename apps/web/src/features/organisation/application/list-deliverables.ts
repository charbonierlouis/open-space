import type { DeliverableKind, Id } from "@open-space/shared/domain";
import type { TaskDeliverable } from "../domain/deliverable";
import { invalid, type OrganisationError } from "../domain/errors";
import { ok, type Result } from "../domain/result";
import type { OrganisationUnitOfWork } from "./ports";

export const DEFAULT_DELIVERABLE_PAGE_SIZE = 50;
export const MAX_DELIVERABLE_PAGE_SIZE = 200;
/** Longueur maximale du texte de recherche. */
export const MAX_DELIVERABLE_SEARCH_LENGTH = 200;

export interface ListDeliverablesQuery {
  readonly officeId?: Id;
  readonly agentId?: Id;
  readonly taskId?: Id;
  readonly kind?: DeliverableKind;
  readonly q?: string;
  readonly limit?: number;
  readonly offset?: number;
}

export interface DeliverablePage {
  readonly deliverables: TaskDeliverable[];
  /** `offset` de la page suivante, `null` à la dernière page. */
  readonly nextOffset: number | null;
}

/**
 * Requête : les livrables de l'entreprise (métadonnées seulement), du plus récent au plus ancien,
 * filtrés par bureau, agent, tâche, type et texte, paginés. Alimente la galerie, la fiche d'un
 * agent et le résultat d'une tâche.
 */
export class ListDeliverables {
  constructor(private readonly uow: OrganisationUnitOfWork) {}

  execute(query: ListDeliverablesQuery = {}): Promise<Result<DeliverablePage, OrganisationError>> {
    const { limit = DEFAULT_DELIVERABLE_PAGE_SIZE, offset = 0, q, ...filter } = query;
    if (!Number.isInteger(limit) || limit < 1 || limit > MAX_DELIVERABLE_PAGE_SIZE) {
      return Promise.resolve(
        invalid("limit", `La limite doit être un entier de 1 à ${MAX_DELIVERABLE_PAGE_SIZE}.`),
      );
    }
    if (!Number.isInteger(offset) || offset < 0) {
      return Promise.resolve(invalid("offset", "Le décalage doit être un entier positif ou nul."));
    }
    const text = q?.trim().slice(0, MAX_DELIVERABLE_SEARCH_LENGTH);
    return this.uow.run(async (tx) => {
      // Un livrable de plus que demandé : sa présence dit s'il existe une page suivante.
      const fetched = await tx.deliverables.list({
        ...filter,
        ...(text ? { text } : {}),
        limit: limit + 1,
        offset,
      });
      return ok({
        deliverables: fetched.slice(0, limit),
        nextOffset: fetched.length > limit ? offset + limit : null,
      });
    });
  }
}
