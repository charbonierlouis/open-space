import { getOrganisationDeps } from "@/features/organisation/interface/http/compose-organisation";
import { reconcileTasks } from "@/features/organisation/interface/http/handlers";

export async function POST(request: Request) {
  return reconcileTasks(request, getOrganisationDeps());
}
