import { AlwaysAllowFromBrowser } from "../application/always-allow-from-browser";
import { BreakRoomFromBrowser } from "../application/break-room-from-browser";
import { AgentGroupsFromBrowser } from "../application/agent-groups-from-browser";
import { DuplicateAgentFromBrowser } from "../application/duplicate-agent-from-browser";
import { ChangeAgentModelFromBrowser } from "../application/change-agent-model-from-browser";
import { RestrictAgentFromBrowser } from "../application/restrict-agent-from-browser";
import { SetAgentPermissionsFromBrowser } from "../application/set-agent-permissions-from-browser";
import { ChangeOfficeFromBrowser } from "../application/change-office-from-browser";
import { CloseOfficeFromBrowser } from "../application/close-office-from-browser";
import { DismissAgentFromBrowser } from "../application/dismiss-agent-from-browser";
import { HireFromCatalogue } from "../application/hire-from-catalogue";
import { LoadOrganisation } from "../application/load-organisation";
import { OpenOfficeFromBrowser } from "../application/open-office-from-browser";
import { ReviseAgentFromBrowser } from "../application/revise-agent-from-browser";
import { TaskCommandsFromBrowser } from "../application/task-commands-from-browser";
import { OrganisationSession } from "../application/organisation-session";
import { HttpOrganisationApi } from "../infrastructure/http-organisation-api";
import { browserFetch } from "./browser-fetch";

/**
 * Racine de composition côté navigateur : l'API locale par `fetch` (même origine), les cas d'usage
 * et la session. Rien n'est appelé à la construction (le rendu serveur reste possible).
 */
export function composeOrganisationSession(): OrganisationSession {
  const api = new HttpOrganisationApi(browserFetch);
  return new OrganisationSession(
    new LoadOrganisation(api),
    new OpenOfficeFromBrowser(api),
    new ChangeOfficeFromBrowser(api),
    new CloseOfficeFromBrowser(api),
    new HireFromCatalogue(api),
    new ReviseAgentFromBrowser(api),
    new DismissAgentFromBrowser(api),
    new TaskCommandsFromBrowser(api),
    new ChangeAgentModelFromBrowser(api),
    new RestrictAgentFromBrowser(api),
    new SetAgentPermissionsFromBrowser(api),
    new AlwaysAllowFromBrowser(api),
    new BreakRoomFromBrowser(api),
    new DuplicateAgentFromBrowser(api),
    new AgentGroupsFromBrowser(api),
  );
}
