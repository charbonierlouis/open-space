import { connection } from "next/server";
import { getOrganisationDeps } from "@/features/organisation/interface/http/compose-organisation";
import {
  createCustomProfile,
  listCatalogue,
} from "@/features/organisation/interface/http/handlers";

export async function GET(request: Request) {
  await connection();
  return listCatalogue(request, getOrganisationDeps());
}

export async function POST(request: Request) {
  return createCustomProfile(request, getOrganisationDeps());
}
