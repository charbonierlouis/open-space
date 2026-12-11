import { getOrganisationDeps } from "@/features/organisation/interface/http/compose-organisation";
import { markConversationRead } from "@/features/organisation/interface/http/handlers";

export async function POST(request: Request) {
  return markConversationRead(request, getOrganisationDeps());
}
