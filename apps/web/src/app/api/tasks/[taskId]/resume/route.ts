import { getOrganisationDeps } from "@/features/organisation/interface/http/compose-organisation";
import { resumePausedTask } from "@/features/organisation/interface/http/handlers";

type Context = { params: Promise<{ taskId: string }> };

export async function POST(request: Request, context: Context) {
  return resumePausedTask(request, getOrganisationDeps(), await context.params);
}
