import type { BreakRoom } from "../domain/break-room";
import type { FloorSlot } from "../domain/floor-slot";
import type { Result } from "../domain/result";
import type { OrganisationApi, OrganisationApiFailure } from "./organisation-api";

/** Échec affichable ; `not_ready` : les données ne sont pas prêtes, aucun appel n'a été fait. */
export type BreakRoomFailure = OrganisationApiFailure | { readonly kind: "not_ready" };

/** Cas d'usage (navigateur) : ajouter ou supprimer la salle de pause (#250). L'API reste l'autorité. */
export class BreakRoomFromBrowser {
  constructor(private readonly api: OrganisationApi) {}

  add(slot: FloorSlot): Promise<Result<BreakRoom, BreakRoomFailure>> {
    return this.api.addBreakRoom(slot);
  }

  remove(): Promise<Result<void, BreakRoomFailure>> {
    return this.api.removeBreakRoom();
  }
}
