import { AlwaysAllowFromBrowser } from "@/features/organisation/application/always-allow-from-browser";
import { BreakRoomFromBrowser } from "@/features/organisation/application/break-room-from-browser";
import { AgentGroupsFromBrowser } from "@/features/organisation/application/agent-groups-from-browser";
import { DuplicateAgentFromBrowser } from "@/features/organisation/application/duplicate-agent-from-browser";
import { ChangeAgentModelFromBrowser } from "@/features/organisation/application/change-agent-model-from-browser";
import { ChangeOfficeFromBrowser } from "@/features/organisation/application/change-office-from-browser";
import { CloseOfficeFromBrowser } from "@/features/organisation/application/close-office-from-browser";
import { DismissAgentFromBrowser } from "@/features/organisation/application/dismiss-agent-from-browser";
import { HireFromCatalogue } from "@/features/organisation/application/hire-from-catalogue";
import { LoadOrganisation } from "@/features/organisation/application/load-organisation";
import { OpenOfficeFromBrowser } from "@/features/organisation/application/open-office-from-browser";
import type { OrganisationApi } from "@/features/organisation/application/organisation-api";
import { OrganisationSession } from "@/features/organisation/application/organisation-session";
import { RestrictAgentFromBrowser } from "@/features/organisation/application/restrict-agent-from-browser";
import { ReviseAgentFromBrowser } from "@/features/organisation/application/revise-agent-from-browser";
import { SetAgentPermissionsFromBrowser } from "@/features/organisation/application/set-agent-permissions-from-browser";
import { TaskCommandsFromBrowser } from "@/features/organisation/application/task-commands-from-browser";

/** La session du navigateur composée sur un faux de l'API. */
export const createTestSession = (api: OrganisationApi): OrganisationSession =>
  new OrganisationSession(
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
