import { connection } from "next/server";
import { getOrganisationDeps } from "@/features/organisation/interface/http/compose-organisation";
import { createOffice, listOffices } from "@/features/organisation/interface/http/handlers";

export async function GET(request: Request) {
  await connection();
  return listOffices(request, getOrganisationDeps());
}

export async function POST(request: Request) {
  return createOffice(request, getOrganisationDeps());
}
