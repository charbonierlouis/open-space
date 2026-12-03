import type { WorkflowApi } from "../application/workflow-api";
import { HttpWorkflowApi } from "../infrastructure/http-workflow-api";
import { browserFetch } from "./browser-fetch";

/** Racine de composition des workflows côté navigateur : l'API locale par `fetch`. */
export const composeWorkflows = (): WorkflowApi => new HttpWorkflowApi(browserFetch);
