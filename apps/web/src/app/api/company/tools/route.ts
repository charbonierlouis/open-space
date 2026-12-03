import { connection } from "next/server";
import { getOrganisationDeps } from "@/features/organisation/interface/http/compose-organisation";
import { addCompanyTool, listCompanyTools } from "@/features/organisation/interface/http/handlers";

export async function GET(request: Request) {
  await connection();
  return listCompanyTools(request, getOrganisationDeps());
}

export async function POST(request: Request) {
  return addCompanyTool(request, getOrganisationDeps());
}
