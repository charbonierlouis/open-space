import { connection } from "next/server";
import { getOrganisationDeps } from "@/features/organisation/interface/http/compose-organisation";
import {
  deleteWorkflow,
  getWorkflow,
  updateWorkflow,
} from "@/features/organisation/interface/http/handlers";

type Context = { params: Promise<{ workflowId: string }> };

export async function GET(request: Request, context: Context) {
  await connection();
  return getWorkflow(request, getOrganisationDeps(), await context.params);
}

export async function PATCH(request: Request, context: Context) {
  return updateWorkflow(request, getOrganisationDeps(), await context.params);
}

export async function DELETE(request: Request, context: Context) {
  return deleteWorkflow(request, getOrganisationDeps(), await context.params);
}
