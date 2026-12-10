import { getOrganisationDeps } from "@/features/organisation/interface/http/compose-organisation";
import { runRoutine } from "@/features/organisation/interface/http/handlers";

type Context = { params: Promise<{ routineId: string }> };

export async function POST(request: Request, context: Context) {
  return runRoutine(request, getOrganisationDeps(), await context.params);
}
