import { getOrganisationDeps } from "@/features/organisation/interface/http/compose-organisation";
import { performAgentAction } from "@/features/organisation/interface/http/handlers";

export async function POST(request: Request) {
  return performAgentAction(request, getOrganisationDeps());
}
