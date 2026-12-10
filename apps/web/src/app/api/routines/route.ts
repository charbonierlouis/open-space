import { connection } from "next/server";
import { getOrganisationDeps } from "@/features/organisation/interface/http/compose-organisation";
import { createRoutine, listRoutines } from "@/features/organisation/interface/http/handlers";

export async function GET(request: Request) {
  await connection();
  return listRoutines(request, getOrganisationDeps());
}

export async function POST(request: Request) {
  return createRoutine(request, getOrganisationDeps());
}
