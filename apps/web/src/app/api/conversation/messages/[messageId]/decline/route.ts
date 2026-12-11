import { getOrganisationDeps } from "@/features/organisation/interface/http/compose-organisation";
import { declineTaskProposal } from "@/features/organisation/interface/http/handlers";

type Context = { params: Promise<{ messageId: string }> };

export async function POST(request: Request, context: Context) {
  return declineTaskProposal(request, getOrganisationDeps(), await context.params);
}
