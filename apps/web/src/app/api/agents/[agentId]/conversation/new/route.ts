import { getOrganisationDeps } from "@/features/organisation/interface/http/compose-organisation";
import { startAgentConversation } from "@/features/organisation/interface/http/handlers";

type Context = { params: Promise<{ agentId: string }> };

export async function POST(request: Request, context: Context) {
  return startAgentConversation(request, getOrganisationDeps(), await context.params);
}
