import { getOrganisationDeps } from "@/features/organisation/interface/http/compose-organisation";
import { createTaskFromAgent } from "@/features/organisation/interface/http/handlers";

export async function POST(request: Request) {
  return createTaskFromAgent(request, getOrganisationDeps());
}
