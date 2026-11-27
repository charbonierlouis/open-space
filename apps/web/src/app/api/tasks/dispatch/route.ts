import { getOrganisationDeps } from "@/features/organisation/interface/http/compose-organisation";
import { dispatchTasks } from "@/features/organisation/interface/http/handlers";

export async function POST(request: Request) {
  return dispatchTasks(request, getOrganisationDeps());
}
