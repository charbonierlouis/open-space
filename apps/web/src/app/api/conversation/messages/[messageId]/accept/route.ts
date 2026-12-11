import { getOrganisationDeps } from "@/features/organisation/interface/http/compose-organisation";
import { acceptTaskProposal } from "@/features/organisation/interface/http/handlers";

type Context = { params: Promise<{ messageId: string }> };

export async function POST(request: Request, context: Context) {
  return acceptTaskProposal(request, getOrganisationDeps(), await context.params);
}
