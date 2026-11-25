import { connection } from "next/server";
import { getOrganisationDeps } from "@/features/organisation/interface/http/compose-organisation";
import { listActivity } from "@/features/organisation/interface/http/handlers";

export async function GET(request: Request) {
  await connection();
  return listActivity(request, getOrganisationDeps());
}
