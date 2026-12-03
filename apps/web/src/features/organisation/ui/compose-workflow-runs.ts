import type { WorkflowRunApi } from "../application/workflow-run-api";
import { HttpWorkflowRunApi } from "../infrastructure/http-workflow-run-api";
import { browserFetch } from "./browser-fetch";

/** Racine de composition du suivi des workflows côté navigateur : l'API locale par `fetch`. */
export const composeWorkflowRuns = (): WorkflowRunApi => new HttpWorkflowRunApi(browserFetch);
