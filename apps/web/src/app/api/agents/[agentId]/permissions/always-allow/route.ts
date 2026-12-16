import { getOrganisationDeps } from "@/features/organisation/interface/http/compose-organisation";
import { alwaysAllowTool } from "@/features/organisation/interface/http/handlers";

type Context = { params: Promise<{ agentId: string }> };

export async function POST(request: Request, context: Context) {
  return alwaysAllowTool(request, getOrganisationDeps(), await context.params);
}
