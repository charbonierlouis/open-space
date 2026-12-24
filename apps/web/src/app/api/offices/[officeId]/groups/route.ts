import { connection } from "next/server";
import { getOrganisationDeps } from "@/features/organisation/interface/http/compose-organisation";
import { createAgentGroup, listAgentGroups } from "@/features/organisation/interface/http/handlers";

type Context = { params: Promise<{ officeId: string }> };

export async function GET(request: Request, context: Context) {
  await connection();
  return listAgentGroups(request, getOrganisationDeps(), await context.params);
}

export async function POST(request: Request, context: Context) {
  return createAgentGroup(request, getOrganisationDeps(), await context.params);
}
