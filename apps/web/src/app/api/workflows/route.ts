import { connection } from "next/server";
import { getOrganisationDeps } from "@/features/organisation/interface/http/compose-organisation";
import { createWorkflow, listWorkflows } from "@/features/organisation/interface/http/handlers";

export async function GET(request: Request) {
  await connection();
  return listWorkflows(request, getOrganisationDeps());
}

export async function POST(request: Request) {
  return createWorkflow(request, getOrganisationDeps());
}
