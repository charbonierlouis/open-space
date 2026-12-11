import { connection } from "next/server";
import { getOrganisationDeps } from "@/features/organisation/interface/http/compose-organisation";
import { getConversationContext } from "@/features/organisation/interface/http/handlers";

export async function GET(request: Request) {
  await connection();
  return getConversationContext(request, getOrganisationDeps());
}
