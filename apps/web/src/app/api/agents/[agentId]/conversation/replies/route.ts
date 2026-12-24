import { getOrganisationDeps } from "@/features/organisation/interface/http/compose-organisation";
import { recordAgentChatReply } from "@/features/organisation/interface/http/handlers";

type Context = { params: Promise<{ agentId: string }> };

export async function POST(request: Request, context: Context) {
  return recordAgentChatReply(request, getOrganisationDeps(), await context.params);
}
