import { getOrganisationDeps } from "@/features/organisation/interface/http/compose-organisation";
import { recordCeoReply } from "@/features/organisation/interface/http/handlers";

export async function POST(request: Request) {
  return recordCeoReply(request, getOrganisationDeps());
}
