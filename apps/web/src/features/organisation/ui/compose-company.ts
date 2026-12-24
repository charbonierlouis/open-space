import type { RedirectMarker } from "../application/ports";
import { LoadCompany } from "../application/load-company";
import { RenameMyCompany } from "../application/rename-my-company";
import { SetAgentLimit } from "../application/set-agent-limit";
import { SetCeoAutoAssign } from "../application/set-ceo-auto-assign";
import { HttpCompanyApi } from "../infrastructure/http-company-api";
import { LocalWelcomeMemory } from "../infrastructure/local-welcome-memory";
import { SessionStorageRedirectMarker } from "../infrastructure/session-storage-redirect-marker";
import { browserFetch } from "./browser-fetch";

/** Racine de composition côté navigateur de l'entreprise : `fetch` même origine, `localStorage` et `sessionStorage`. */
export function composeCompany(): {
  load: LoadCompany;
  rename: RenameMyCompany;
  setCeoAutoAssign: SetCeoAutoAssign;
  setAgentLimit: SetAgentLimit;
  marker: RedirectMarker;
} {
  const api = new HttpCompanyApi(browserFetch);
  return {
    load: new LoadCompany(api, new LocalWelcomeMemory()),
    rename: new RenameMyCompany(api),
    setCeoAutoAssign: new SetCeoAutoAssign(api),
    setAgentLimit: new SetAgentLimit(api),
    marker: new SessionStorageRedirectMarker(),
  };
}
