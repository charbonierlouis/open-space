import { connection } from "next/server";
import { getOrganisationDeps } from "@/features/organisation/interface/http/compose-organisation";
import { getRoutineHistory } from "@/features/organisation/interface/http/handlers";

type Context = { params: Promise<{ routineId: string }> };

export async function GET(request: Request, context: Context) {
  await connection();
  return getRoutineHistory(request, getOrganisationDeps(), await context.params);
}
