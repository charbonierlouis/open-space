import { deploymentIdFromEnv } from "../../infrastructure/env-deployment-id";
import { getSiteVersion } from "./version-handler";

/** Racine de composition de `GET /api/version` : l'identifiant vient de l'environnement. */
export function siteVersionResponse(): Response {
  return getSiteVersion({ deploymentId: () => deploymentIdFromEnv() });
}
