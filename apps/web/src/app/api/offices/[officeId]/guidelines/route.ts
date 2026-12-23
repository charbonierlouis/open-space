import { getOrganisationDeps } from "@/features/organisation/interface/http/compose-organisation";
import { addOfficeGuideline } from "@/features/organisation/interface/http/handlers";

type Context = { params: Promise<{ officeId: string }> };

export async function POST(request: Request, context: Context) {
  return addOfficeGuideline(request, getOrganisationDeps(), await context.params);
}
