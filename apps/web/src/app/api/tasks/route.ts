import { connection } from "next/server";
import { getOrganisationDeps } from "@/features/organisation/interface/http/compose-organisation";
import { createTask, listTasks } from "@/features/organisation/interface/http/handlers";

export async function GET(request: Request) {
  await connection();
  return listTasks(request, getOrganisationDeps());
}

export async function POST(request: Request) {
  return createTask(request, getOrganisationDeps());
}
