import { getOrganisationDeps } from "@/features/organisation/interface/http/compose-organisation";
import { listPendingQuestions } from "@/features/organisation/interface/http/handlers";

export async function GET(request: Request) {
  return listPendingQuestions(request, getOrganisationDeps());
}
