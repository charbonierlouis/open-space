import { connection } from "next/server";
import { getOrganisationDeps } from "@/features/organisation/interface/http/compose-organisation";
import {
  deleteRoutine,
  getRoutine,
  updateRoutine,
} from "@/features/organisation/interface/http/handlers";

type Context = { params: Promise<{ routineId: string }> };

export async function GET(request: Request, context: Context) {
  await connection();
  return getRoutine(request, getOrganisationDeps(), await context.params);
}

export async function PATCH(request: Request, context: Context) {
  return updateRoutine(request, getOrganisationDeps(), await context.params);
}

export async function DELETE(request: Request, context: Context) {
  return deleteRoutine(request, getOrganisationDeps(), await context.params);
}
