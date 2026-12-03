import { getOrganisationDeps } from "@/features/organisation/interface/http/compose-organisation";
import { setAgentToolAccess } from "@/features/organisation/interface/http/handlers";

type Context = { params: Promise<{ agentId: string }> };

export async function PUT(request: Request, context: Context) {
  return setAgentToolAccess(request, getOrganisationDeps(), await context.params);
}
