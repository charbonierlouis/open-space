import { connection } from "next/server";
import { getOrganisationDeps } from "@/features/organisation/interface/http/compose-organisation";
import {
  deleteAgentConversation,
  getPastAgentConversation,
} from "@/features/organisation/interface/http/handlers";

type Context = { params: Promise<{ agentId: string; conversationId: string }> };

export async function GET(request: Request, context: Context) {
  await connection();
  return getPastAgentConversation(request, getOrganisationDeps(), await context.params);
}

export async function DELETE(request: Request, context: Context) {
  return deleteAgentConversation(request, getOrganisationDeps(), await context.params);
}
