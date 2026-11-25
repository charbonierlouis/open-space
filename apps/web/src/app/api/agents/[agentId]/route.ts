import { connection } from "next/server";
import { getOrganisationDeps } from "@/features/organisation/interface/http/compose-organisation";
import {
  deleteAgent,
  getAgent,
  updateAgent,
} from "@/features/organisation/interface/http/handlers";

type Context = { params: Promise<{ agentId: string }> };

export async function GET(request: Request, context: Context) {
  await connection();
  return getAgent(request, getOrganisationDeps(), await context.params);
}

export async function PATCH(request: Request, context: Context) {
  return updateAgent(request, getOrganisationDeps(), await context.params);
}

export async function DELETE(request: Request, context: Context) {
  return deleteAgent(request, getOrganisationDeps(), await context.params);
}
