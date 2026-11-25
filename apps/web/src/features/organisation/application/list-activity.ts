import type { Id } from "@open-space/shared/domain";
import type { ActivityEntry } from "../domain/activity";
import { invalid, type OrganisationError } from "../domain/errors";
import { ok, type Result } from "../domain/result";
import type { OrganisationUnitOfWork } from "./ports";

export const MAX_ACTIVITY_PAGE_SIZE = 100;

export interface ListActivityQuery {
  readonly officeId?: Id;
  readonly agentId?: Id;
  readonly taskId?: Id;
  /** Curseur : identifiant de la dernière entrée de la page précédente. */
  readonly before?: Id;
  readonly limit: number;
}

export interface ActivityPage {
  readonly entries: ActivityEntry[];
  /** Curseur de la page suivante, `null` à la dernière page. */
  readonly nextCursor: Id | null;
}

/** Requête : le journal d'activité, antichronologique, paginé par curseur. */
export class ListActivity {
  constructor(private readonly uow: OrganisationUnitOfWork) {}

  execute(query: ListActivityQuery): Promise<Result<ActivityPage, OrganisationError>> {
    const { limit } = query;
    if (!Number.isInteger(limit) || limit < 1 || limit > MAX_ACTIVITY_PAGE_SIZE) {
      return Promise.resolve(
        invalid("limit", `La limite doit être un entier de 1 à ${MAX_ACTIVITY_PAGE_SIZE}.`),
      );
    }
    return this.uow.run(async (tx) => {
      // Une entrée de plus que demandé : sa présence dit s'il existe une page suivante.
      const fetched = await tx.activity.list({ ...query, limit: limit + 1 });
      const entries = fetched.slice(0, limit);
      const last = entries[entries.length - 1];
      return ok({ entries, nextCursor: fetched.length > limit && last ? last.id : null });
    });
  }
}
