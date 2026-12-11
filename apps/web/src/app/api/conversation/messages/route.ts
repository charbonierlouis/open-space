import { getOrganisationDeps } from "@/features/organisation/interface/http/compose-organisation";
import { sendConversationMessage } from "@/features/organisation/interface/http/handlers";

export async function POST(request: Request) {
  return sendConversationMessage(request, getOrganisationDeps());
}
