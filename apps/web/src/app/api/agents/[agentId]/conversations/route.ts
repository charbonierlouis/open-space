import { connection } from "next/server";
import { getOrganisationDeps } from "@/features/organisation/interface/http/compose-organisation";
import { listAgentConversations } from "@/features/organisation/interface/http/handlers";

type Context = { params: Promise<{ agentId: string }> };

export async function GET(request: Request, context: Context) {
  await connection();
  return listAgentConversations(request, getOrganisationDeps(), await context.params);
}
