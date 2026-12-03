import type { OrganisationApi } from "../application/organisation-api";
import type { WorkflowApi } from "../application/workflow-api";
import { HttpOrganisationApi } from "../infrastructure/http-organisation-api";
import { HttpWorkflowApi } from "../infrastructure/http-workflow-api";
import { browserFetch } from "./browser-fetch";

/** Racine de composition des workflows côté navigateur : l'API locale par `fetch`. */
export const composeWorkflows = (): WorkflowApi => new HttpWorkflowApi(browserFetch);

/** Les agents de l'entreprise (ceux qui peuvent tenir une étape), lus par la même API locale. */
export const composeAgentsReader = (): Pick<OrganisationApi, "listAgents"> =>
  new HttpOrganisationApi(browserFetch);
