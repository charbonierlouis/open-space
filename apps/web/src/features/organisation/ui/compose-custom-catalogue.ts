import type { OrganisationApi } from "../application/organisation-api";
import { HttpOrganisationApi } from "../infrastructure/http-organisation-api";
import { browserFetch } from "./browser-fetch";

/** Racine de composition du catalogue personnel côté navigateur : l'API locale par `fetch`. */
export function composeCustomCatalogue(): Pick<
  OrganisationApi,
  "listCatalogue" | "createCustomProfile"
> {
  return new HttpOrganisationApi(browserFetch);
}
