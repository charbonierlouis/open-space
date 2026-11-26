import { connection } from "next/server";
import { getOrganisationDeps } from "@/features/organisation/interface/http/compose-organisation";
import { listFreeSlots } from "@/features/organisation/interface/http/handlers";

export async function GET(request: Request) {
  await connection();
  return listFreeSlots(request, getOrganisationDeps());
}
