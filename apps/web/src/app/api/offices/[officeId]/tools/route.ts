import { getOrganisationDeps } from "@/features/organisation/interface/http/compose-organisation";
import { setOfficeToolAccess } from "@/features/organisation/interface/http/handlers";

type Context = { params: Promise<{ officeId: string }> };

export async function PUT(request: Request, context: Context) {
  return setOfficeToolAccess(request, getOrganisationDeps(), await context.params);
}
