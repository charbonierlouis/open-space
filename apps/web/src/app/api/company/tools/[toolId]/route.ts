import { getOrganisationDeps } from "@/features/organisation/interface/http/compose-organisation";
import { removeCompanyTool } from "@/features/organisation/interface/http/handlers";

type Context = { params: Promise<{ toolId: string }> };

export async function DELETE(request: Request, context: Context) {
  return removeCompanyTool(request, getOrganisationDeps(), await context.params);
}
