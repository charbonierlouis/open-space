import { getOrganisationDeps } from "@/features/organisation/interface/http/compose-organisation";
import { getWorkflowRun, startWorkflowRun } from "@/features/organisation/interface/http/handlers";

type Context = { params: Promise<{ taskId: string }> };

export async function GET(request: Request, context: Context) {
  return getWorkflowRun(request, getOrganisationDeps(), await context.params);
}

export async function POST(request: Request, context: Context) {
  return startWorkflowRun(request, getOrganisationDeps(), await context.params);
}
