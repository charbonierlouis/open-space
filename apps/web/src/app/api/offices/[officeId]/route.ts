import { connection } from "next/server";
import { getOrganisationDeps } from "@/features/organisation/interface/http/compose-organisation";
import {
  deleteOffice,
  getOffice,
  updateOffice,
} from "@/features/organisation/interface/http/handlers";

type Context = { params: Promise<{ officeId: string }> };

export async function GET(request: Request, context: Context) {
  await connection();
  return getOffice(request, getOrganisationDeps(), await context.params);
}

export async function PATCH(request: Request, context: Context) {
  return updateOffice(request, getOrganisationDeps(), await context.params);
}

export async function DELETE(request: Request, context: Context) {
  return deleteOffice(request, getOrganisationDeps(), await context.params);
}
