import { connection } from "next/server";
import { getOrganisationDeps } from "@/features/organisation/interface/http/compose-organisation";
import { getCompany, renameCompany } from "@/features/organisation/interface/http/handlers";

export async function GET(request: Request) {
  await connection();
  return getCompany(request, getOrganisationDeps());
}

export async function PATCH(request: Request) {
  return renameCompany(request, getOrganisationDeps());
}
