import { connection } from "next/server";
import { getOrganisationDeps } from "@/features/organisation/interface/http/compose-organisation";
import { deleteTask, getTask, updateTask } from "@/features/organisation/interface/http/handlers";

type Context = { params: Promise<{ taskId: string }> };

export async function GET(request: Request, context: Context) {
  await connection();
  return getTask(request, getOrganisationDeps(), await context.params);
}

export async function PATCH(request: Request, context: Context) {
  return updateTask(request, getOrganisationDeps(), await context.params);
}

export async function DELETE(request: Request, context: Context) {
  return deleteTask(request, getOrganisationDeps(), await context.params);
}
