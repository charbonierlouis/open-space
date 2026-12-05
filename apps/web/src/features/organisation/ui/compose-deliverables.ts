import type { OrganisationApi } from "../application/organisation-api";
import { ReadDeliverable, RevealDeliverable } from "../application/read-deliverable";
import { BridgeDeliverableAccess } from "../infrastructure/bridge-deliverable-access";
import type { ChannelLike } from "../infrastructure/bridge-task-execution-link";
import { HttpOrganisationApi } from "../infrastructure/http-organisation-api";
import { browserFetch } from "./browser-fetch";

/** Les livrables de l'entreprise (métadonnées), lus par l'API locale : jamais leur contenu. */
export const composeDeliverableList = (): Pick<OrganisationApi, "listDeliverables"> =>
  new HttpOrganisationApi(browserFetch);

/** Lecture et révélation des fichiers de l'ordinateur : cas d'usage sur la couche anti-corruption du canal. */
export function composeDeliverableAccess(channel: ChannelLike): {
  read: ReadDeliverable;
  reveal: RevealDeliverable;
} {
  const access = new BridgeDeliverableAccess(channel);
  return { read: new ReadDeliverable(access), reveal: new RevealDeliverable(access) };
}
