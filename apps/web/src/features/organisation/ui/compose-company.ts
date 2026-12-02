import { LoadCompany } from "../application/load-company";
import { RenameMyCompany } from "../application/rename-my-company";
import { HttpCompanyApi } from "../infrastructure/http-company-api";
import { LocalWelcomeMemory } from "../infrastructure/local-welcome-memory";

/** Racine de composition côté navigateur de l'entreprise : `fetch` même origine et `localStorage`. */
export function composeCompany(): { load: LoadCompany; rename: RenameMyCompany } {
  const api = new HttpCompanyApi((url, init) => fetch(url, init));
  return { load: new LoadCompany(api, new LocalWelcomeMemory()), rename: new RenameMyCompany(api) };
}
