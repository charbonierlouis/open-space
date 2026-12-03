import { getOrganisationDeps } from "@/features/organisation/interface/http/compose-organisation";
import { duplicateWorkflow } from "@/features/organisation/interface/http/handlers";

type Context = { params: Promise<{ workflowId: string }> };

export async function POST(request: Request, context: Context) {
  return duplicateWorkflow(request, getOrganisationDeps(), await context.params);
}
