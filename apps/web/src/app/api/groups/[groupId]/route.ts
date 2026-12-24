import { getOrganisationDeps } from "@/features/organisation/interface/http/compose-organisation";
import {
  deleteAgentGroup,
  updateAgentGroup,
} from "@/features/organisation/interface/http/handlers";

type Context = { params: Promise<{ groupId: string }> };

export async function PATCH(request: Request, context: Context) {
  return updateAgentGroup(request, getOrganisationDeps(), await context.params);
}

export async function DELETE(request: Request, context: Context) {
  return deleteAgentGroup(request, getOrganisationDeps(), await context.params);
}
