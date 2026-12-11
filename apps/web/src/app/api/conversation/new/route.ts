import { getOrganisationDeps } from "@/features/organisation/interface/http/compose-organisation";
import { startNewConversation } from "@/features/organisation/interface/http/handlers";

export async function POST(request: Request) {
  return startNewConversation(request, getOrganisationDeps());
}
