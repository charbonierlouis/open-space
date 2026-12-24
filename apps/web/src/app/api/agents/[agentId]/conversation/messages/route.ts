import { getOrganisationDeps } from "@/features/organisation/interface/http/compose-organisation";
import { sendAgentChatMessage } from "@/features/organisation/interface/http/handlers";

type Context = { params: Promise<{ agentId: string }> };

export async function POST(request: Request, context: Context) {
  return sendAgentChatMessage(request, getOrganisationDeps(), await context.params);
}
