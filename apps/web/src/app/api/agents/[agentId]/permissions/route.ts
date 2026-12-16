import { getOrganisationDeps } from "@/features/organisation/interface/http/compose-organisation";
import { setAgentPermissions } from "@/features/organisation/interface/http/handlers";

type Context = { params: Promise<{ agentId: string }> };

export async function PUT(request: Request, context: Context) {
  return setAgentPermissions(request, getOrganisationDeps(), await context.params);
}
