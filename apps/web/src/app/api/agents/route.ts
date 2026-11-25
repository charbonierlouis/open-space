import { connection } from "next/server";
import { getOrganisationDeps } from "@/features/organisation/interface/http/compose-organisation";
import { createAgent, listAgents } from "@/features/organisation/interface/http/handlers";

export async function GET(request: Request) {
  await connection();
  return listAgents(request, getOrganisationDeps());
}

export async function POST(request: Request) {
  return createAgent(request, getOrganisationDeps());
}
