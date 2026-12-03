import { getOrganisationDeps } from "@/features/organisation/interface/http/compose-organisation";
import { stopWorkflowRun } from "@/features/organisation/interface/http/handlers";

type Context = { params: Promise<{ taskId: string }> };

export async function POST(request: Request, context: Context) {
  return stopWorkflowRun(request, getOrganisationDeps(), await context.params);
}
