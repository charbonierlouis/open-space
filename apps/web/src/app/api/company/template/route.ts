import { getOrganisationDeps } from "@/features/organisation/interface/http/compose-organisation";
import { applyCompanyTemplate } from "@/features/organisation/interface/http/handlers";

export async function POST(request: Request) {
  return applyCompanyTemplate(request, getOrganisationDeps());
}
