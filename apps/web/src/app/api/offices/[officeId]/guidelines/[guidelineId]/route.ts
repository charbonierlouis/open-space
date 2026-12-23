import { getOrganisationDeps } from "@/features/organisation/interface/http/compose-organisation";
import {
  removeOfficeGuideline,
  reviseOfficeGuideline,
} from "@/features/organisation/interface/http/handlers";

type Context = { params: Promise<{ officeId: string; guidelineId: string }> };

export async function PATCH(request: Request, context: Context) {
  return reviseOfficeGuideline(request, getOrganisationDeps(), await context.params);
}

export async function DELETE(request: Request, context: Context) {
  return removeOfficeGuideline(request, getOrganisationDeps(), await context.params);
}
